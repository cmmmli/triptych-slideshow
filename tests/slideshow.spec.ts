import { type Page } from '@playwright/test';
import { test, expect, setup, portraits, slot, shown, settle } from './helpers';

const toast = (page: Page) => page.locator('#toast');

// 表示が before から変わるのを待って、変わった後の表示を返す
async function changedFrom(page: Page, before: (string | null)[]) {
  await expect.poll(() => shown(page)).not.toEqual(before);
  return settle(page);
}

test.describe('読み込み', () => {
  test('3枚横並びで、違う画像が3枚表示される', async ({ page }) => {
    await setup(page);
    const s = await settle(page);
    expect(s).toHaveLength(3);
    expect(new Set(s).size).toBe(3);
    expect(s).not.toContain(null);
  });

  test('Esc で最初の画面に戻り、「最近のフォルダ」から開き直せる', async ({ page }) => {
    await setup(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('#start')).toBeVisible();

    await page.locator('.recent-open', { hasText: 'photos' }).click();
    await expect(page.locator('#start')).toBeHidden();
    await expect(toast(page)).toHaveText('8 枚の画像を読み込みました');
  });
});

test.describe('次へ・前へ', () => {
  test('→ で1枚ずつ左から順番に入れ替わる', async ({ page }) => {
    await setup(page);
    const s0 = await settle(page);

    await page.keyboard.press('ArrowRight');
    const s1 = await changedFrom(page, s0);
    expect(s1.slice(1)).toEqual(s0.slice(1));
    expect(s0).not.toContain(s1[0]);

    await page.keyboard.press('ArrowRight');
    const s2 = await changedFrom(page, s1);
    expect([s2[0], s2[2]]).toEqual([s1[0], s1[2]]);
  });

  test('← で履歴を戻り、→ で同じ並びに進み直せる', async ({ page }) => {
    await setup(page);
    const s0 = await settle(page);
    await page.keyboard.press('ArrowRight');
    const s1 = await changedFrom(page, s0);

    await page.keyboard.press('ArrowLeft');
    expect(await changedFrom(page, s1)).toEqual(s0);
    await page.keyboard.press('ArrowRight');
    expect(await changedFrom(page, s0)).toEqual(s1);
  });

  test('シャッフルでは一巡するまで同じ画像は出ず、直前に見た画像は次の巡の初めに出ない', async ({ page }) => {
    await setup(page, { images: portraits(9), settings: { mode: 1 } });
    const seen = [(await settle(page))[0]];
    for (let n = 0; n < 14; n++) {
      await page.keyboard.press('ArrowRight');
      seen.push((await changedFrom(page, [seen.at(-1)!]))[0]);
    }
    expect(new Set(seen.slice(0, 9)).size).toBe(9);
    // 一巡の最後の3枚は、次の巡では後ろに回る
    for (const name of seen.slice(6, 9)) expect(seen.slice(9, 15)).not.toContain(name);
  });

  test('最初の並びで ← を押すと、履歴がないと表示される', async ({ page }) => {
    await setup(page);
    await page.keyboard.press('ArrowLeft');
    await expect(toast(page)).toHaveText('これより前の履歴はありません');
  });

  test('クリックした枠だけ入れ替わる', async ({ page }) => {
    await setup(page);
    const s0 = await settle(page);
    await slot(page, 2).click();
    const s1 = await changedFrom(page, s0);
    expect(s1.slice(0, 2)).toEqual(s0.slice(0, 2));
    expect(s0).not.toContain(s1[2]);
  });

  test('C で入れ替え方を切り替え、「全部まとめて」なら3枚とも入れ替わる', async ({ page }) => {
    await setup(page);
    await page.keyboard.press('c');
    await expect(toast(page)).toHaveText('入れ替え方：1枚ずつランダム');
    await page.keyboard.press('c');
    await expect(toast(page)).toHaveText('入れ替え方：全部まとめて');

    const s0 = await settle(page);
    await page.keyboard.press('ArrowRight');
    const s1 = await changedFrom(page, s0);
    for (const name of s1) expect(s0).not.toContain(name);

    await page.keyboard.press('c');
    await expect(toast(page)).toHaveText('入れ替え方：1枚ずつ順番');
  });
});

test.describe('再生', () => {
  test('表示間隔ごとに自動で次へ進み、Space で止まる', async ({ page }) => {
    await setup(page, { settings: { interval: 1 } });
    const s0 = await settle(page);
    await changedFrom(page, s0); // 1秒後に自動で進む

    await page.keyboard.press(' ');
    await expect(toast(page)).toHaveText('⏸ 一時停止');
    const paused = await settle(page);
    await page.waitForTimeout(2000);
    expect(await shown(page)).toEqual(paused);

    await page.keyboard.press(' ');
    await expect(toast(page)).toHaveText('▶ 再生');
    await changedFrom(page, paused);
  });

  test('+ / - で表示間隔を変える', async ({ page }) => {
    await setup(page, { settings: { interval: 5 } });
    await page.keyboard.press('+');
    await expect(toast(page)).toHaveText('表示間隔 8 秒');
    await page.keyboard.press('-');
    await page.keyboard.press('-');
    await expect(toast(page)).toHaveText('表示間隔 3 秒');
  });
});

test.describe('表示モード', () => {
  test('1 で1枚表示、3 で3枚に戻すと今の画像が中央に来る', async ({ page }) => {
    await setup(page);
    const s0 = await settle(page);

    await page.keyboard.press('1');
    await expect(toast(page)).toHaveText('1枚表示');
    await expect(page.locator('.slot')).toHaveCount(1);
    const one = await settle(page);
    expect(one).toEqual([s0[0]]);

    await page.keyboard.press('3');
    await expect(page.locator('.slot')).toHaveCount(3);
    await expect.poll(async () => (await shown(page)).filter(Boolean).length).toBe(3);
    expect((await settle(page))[1]).toBe(one[0]);
  });

  test('1枚表示の → は1枚ずつ進む', async ({ page }) => {
    await setup(page, { settings: { mode: 1 } });
    const s0 = await settle(page);
    await page.keyboard.press('ArrowRight');
    const s1 = await changedFrom(page, s0);
    expect(s1).toHaveLength(1);
    expect(s1[0]).not.toBe(s0[0]);
  });

  test('3枚表示で「縦長画像のみ」が ON なら横長は出ない', async ({ page }) => {
    const images = [...portraits(4), ...Array.from({ length: 4 }, (_, i) => ({ path: `l${i}.png`, w: 600, h: 400 }))];
    await setup(page, { images, settings: { change: 'all' } });
    for (let n = 0; n < 5; n++) {
      const s = await settle(page);
      for (const name of s) expect(name).toMatch(/^p/);
      await page.keyboard.press('ArrowRight');
    }
  });

  test('「縦長画像のみ」を OFF にすると横長も並べ、幅は画像の比率に合わせる', async ({ page }) => {
    const images = Array.from({ length: 3 }, (_, i) => ({ path: `l${i}.png`, w: 600, h: 400 }));
    await setup(page, { images });
    await page.keyboard.press('p');
    await expect(toast(page)).toHaveText('縦長画像のみ OFF（横長も混ぜて並べる）');
    // 3:2 の横長は画面に1枚しか入らないので、残りの枠は空になる
    await expect.poll(async () => (await shown(page)).filter(Boolean).length).toBe(1);
    await expect(page.locator('.slot.empty')).toHaveCount(2);
  });

  test('横長も混ぜて並べるときも、→ で入れ替わるのは1枚ずつ', async ({ page }) => {
    // 16:10 の画面に、スマホの写真によくある 3:4 の縦長と 4:3 の横長を混ぜる
    await page.setViewportSize({ width: 1440, height: 900 });
    const images = [
      ...Array.from({ length: 10 }, (_, i) => ({ path: `p${i}.png`, w: 300, h: 400 })),
      ...Array.from({ length: 10 }, (_, i) => ({ path: `l${i}.png`, w: 400, h: 300 })),
    ];
    await setup(page, { images, settings: { portraitOnly: false } });
    let prev = await settle(page);
    for (let n = 0; n < 15; n++) {
      // この比率なら常に2枚以上並ぶ（1枚だけになるのは、並び全体を作り直してしまっていたときの症状）
      expect(prev.filter(Boolean).length).toBeGreaterThanOrEqual(2);
      await page.keyboard.press('ArrowRight');
      const cur = await changedFrom(page, prev);
      // 表示されていた画像のうち、入れ替わったのは1枚だけ（空いた枠に足されるのは構わない）
      expect(cur.filter((name, k) => prev[k] !== null && name !== prev[k])).toHaveLength(1);
      prev = cur;
    }
  });

  test('一巡の境目で縦長が残り少なくても、並び全体は作り直さない', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() =>
      localStorage.setItem('triptych-settings', JSON.stringify({ interval: 120, portraitOnly: false, shuffle: false })),
    );
    await page.route('https://example.com/**', (route) => {
      const [w, h] = route.request().url().includes('/l') ? [400, 300] : [300, 400];
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"/>`,
      });
    });
    // 横長10枚の後に縦長3枚。縦長を探す間に、同じ横長を一巡の前後で2回ずつ飛ばすことになる。
    // フォルダだと読み込む順番が決まらないので、順番どおりに読む URL で開く
    const names = [...Array.from({ length: 10 }, (_, i) => `l${i}.svg`), 'p0.svg', 'p1.svg', 'p2.svg'];
    await page.goto('/');
    await page.getByText('画像の URL から再生').click();
    await page.locator('#urlInput').fill(names.map((n) => `https://example.com/${n}`).join('\n'));
    await page.getByRole('button', { name: 'URL で再生' }).click();
    await expect(page.locator('.slot img.show').first()).toBeVisible();

    let prev = await settle(page);
    expect(prev.filter(Boolean)).toHaveLength(2);
    for (let n = 0; n < 8; n++) {
      await page.keyboard.press('ArrowRight');
      const cur = await changedFrom(page, prev);
      expect(cur.filter((name, k) => prev[k] !== null && name !== prev[k])).toHaveLength(1);
      prev = cur;
    }
  });

  test('Z / G / I で見た目の設定を切り替える', async ({ page }) => {
    await setup(page);
    const stage = page.locator('#stage');
    await page.keyboard.press('z');
    await expect(stage).toHaveClass(/cover/);
    await page.keyboard.press('g');
    await expect(stage).toHaveClass(/gap/);
    await page.keyboard.press('i');
    await expect(stage).toHaveClass(/info/);
    await expect(slot(page, 0).locator('.cap')).toBeVisible();
    await page.keyboard.press('z');
    await expect(stage).not.toHaveClass(/cover/);
  });

  test('H でキー操作一覧を開閉する', async ({ page }) => {
    await setup(page);
    await page.keyboard.press('h');
    await expect(page.locator('#help')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#help')).toBeHidden();
    await expect(page.locator('#start')).toBeHidden();
  });

  test('フルスクリーン中の Esc は、ヘルプを閉じてからフルスクリーンを解除する', async ({ page }) => {
    await setup(page);
    const isFullscreen = () => page.evaluate(() => !!document.fullscreenElement);
    // 本物のブラウザは Esc を先に取ってフルスクリーンを解除してしまう（テストでは起きない）。
    // それを防ぐ Keyboard Lock を呼んでいるかを確かめる
    await page.evaluate(() => {
      const w = window as unknown as { lockedKeys?: string[] };
      const kb = (navigator as unknown as { keyboard: object }).keyboard;
      Object.assign(kb, { lock: async (keys: string[]) => void (w.lockedKeys = keys) });
    });
    await page.keyboard.press('f');
    await expect.poll(isFullscreen).toBe(true);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { lockedKeys?: string[] }).lockedKeys))
      .toEqual(['Escape']);
    await page.keyboard.press('?');
    await expect(page.locator('#help')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.locator('#help')).toBeHidden();
    expect(await isFullscreen()).toBe(true);

    await page.keyboard.press('Escape');
    await expect.poll(isFullscreen).toBe(false);
    await expect(page.locator('#start')).toBeHidden();
  });
});
