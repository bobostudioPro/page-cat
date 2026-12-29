import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

// Use fresh browser contexts so the checks never write into a reader's library.
const url = process.env.PAGECAT_URL || 'http://localhost:5173/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const errors = [];

async function library(mobile = false) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  await expect(page.locator('.book-cover')).toHaveCount(6);
  return page;
}

async function checkCompanions(page) {
  const cat = page.locator('.cat-pet');
  const stage = page.locator('.cat-stage');
  await cat.click();
  await expect(stage).toHaveClass(/happy/);
  await page.locator('.cat-toy').click();
  await expect(stage).toHaveClass(/playing/);
  await page.getByRole('button', { name: '喂食' }).click();
  await expect(stage).toHaveClass(/eating/);
  await page.locator('.plant-pot').click();
  await expect(page.locator('.plant-stage')).toHaveClass(/water/);
  await page.getByRole('button', { name: '给盆栽施肥' }).click();
  await expect(page.locator('.plant-stage')).toHaveClass(/fertilize/);
  await page.getByRole('button', { name: '给盆栽驱虫' }).click();
  await expect(page.locator('.plant-stage')).toHaveClass(/pest/);
  await cat.hover();
  const handle = page.locator('.shelf-cat .desk-grip');
  await handle.dragTo(page.locator('.shelf-row').first());
  await expect(page.locator('.shelf-seat .cat-pet')).toHaveCount(1);
  await expect(page.locator('.book-cover')).toHaveCount(6);
  await page.reload();
  await expect(page.locator('.shelf-seat .cat-pet')).toHaveCount(1);
  await handle.press('Home');
  await expect(page.locator('.study .cat-pet')).toHaveCount(1);
}

async function checkBooks(page) {
  const covers = page.locator('.book-cover');
  await page.keyboard.press('/');
  await page.keyboard.type('gatsby');
  await expect(covers).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '未读', exact: true }).click();
  await expect(covers).toHaveCount(2);
  await page.getByRole('button', { name: '全部', exact: true }).click();
  await page.getByRole('button', { name: '书脊视图' }).click();
  await page.reload();
  await expect(page.locator('.book-spine')).toHaveCount(6);
  await page.getByRole('button', { name: '封面视图' }).click();
  const label = await covers.first().getAttribute('aria-label');
  await covers.first().dragTo(covers.last(), { targetPosition: { x: 120, y: 80 } });
  await expect(covers.last()).toHaveAttribute('aria-label', label);
  await page.reload();
  await expect(covers.last()).toHaveAttribute('aria-label', label);
  await page.locator('.continue-card').click();
  await expect(page).toHaveURL(/read\/sample-gatsby/);
  await expect(page.locator('canvas').first()).toBeVisible();
}

async function checkSpreadCurl(page) {
  const book = page.locator('.spread-book');
  await expect(book).toBeVisible();
  await expect(page.getByRole('button', { name: '双页摊开' })).toHaveAttribute('aria-pressed', 'true');
  const left = () => book.getAttribute('data-left').then(Number);
  const right = () => book.getAttribute('data-right').then(Number);
  await page.getByLabel('页码').fill('1');
  await page.getByLabel('页码').press('Enter');
  await expect(book).toHaveAttribute('data-left', '0');
  await expect(book).toHaveAttribute('data-right', '1');
  await expect(page.locator('.endpaper-front .bookplate')).toBeVisible();
  await expect(page.locator('.spread-half.right .pdf-page[data-status="ready"]')).toBeVisible();

  // Keyboard turns one leaf: endpaper + p1 becomes p2 + p3.
  await page.keyboard.press('ArrowRight');
  await expect(book).toHaveClass(/is-turning/);
  await expect(book).toHaveAttribute('data-left', '2', { timeout: 6000 });
  await expect(book).toHaveAttribute('data-right', '3');
  await expect(page.locator('.spread-turn-canvas')).toBeHidden();
  await expect(page.locator('.spread-half.left .textLayer span').first()).toBeAttached();

  // Dragging the right corner out and back cancels without changing the spread.
  const rightHalf = page.locator('.spread-half.right');
  let box = await rightHalf.boundingBox();
  let x = box.x + box.width - 6, y = box.y + box.height - 16;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - box.width * 0.45, y - 120, { steps: 10 });
  await expect(page.locator('.spread-turn-canvas')).toBeVisible();
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.spread-turn-canvas')).toBeHidden({ timeout: 4000 });
  assert.equal(await left(), 2);

  // Real drag across the spine lands pages 4 and 5.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(box.x - box.width * 0.3, y - 80, { steps: 12 });
  await page.mouse.up();
  await expect(book).toHaveAttribute('data-left', '4', { timeout: 6000 });
  await expect(book).toHaveAttribute('data-right', '5');

  // Edge button click turns backward one spread (2 and 3).
  await page.getByRole('button', { name: '翻到上一个跨页' }).click();
  await expect(book).toHaveAttribute('data-left', '2', { timeout: 6000 });
  await expect(book).toHaveAttribute('data-right', '3');

  // Non-adjacent page-number jump still lands on the target's spread.
  await page.getByLabel('页码').fill('11');
  await page.getByLabel('页码').press('Enter');
  await expect(book).toHaveAttribute('data-left', '10', { timeout: 6000 });
  await expect(book).toHaveAttribute('data-right', '11');

  const afterThemes = ['12', '14'];
  let index = 0;
  for (const theme of ['sepia', 'night']) {
    await page.getByRole('button', { name: '切换阅读灯光' }).click();
    await expect(page.locator('.reader')).toHaveClass(new RegExp(theme));
    await page.keyboard.press('ArrowRight');
    await expect(book).toHaveAttribute('data-left', afterThemes[index++], { timeout: 6000 });
    await expect(page.locator('.spread-turn-canvas')).toBeHidden();
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('ArrowLeft');
  await expect(book).toHaveAttribute('data-left', '12');
  await expect(book).not.toHaveClass(/is-turning/);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.ok((await left()) > 0 && (await right()) > 0);
  // Return lighting to paper so single-page theme checks start from paper.
  await page.getByRole('button', { name: '切换阅读灯光' }).click();
  await expect(page.locator('.reader')).toHaveClass(/theme-paper/);
}

async function checkCurl(page) {
  await checkSpreadCurl(page);

  await page.getByRole('button', { name: '滚动阅读' }).click();
  await expect(page.locator('.scroll-pages')).toBeVisible();
  await page.getByRole('button', { name: '单页翻页' }).click();
  const current = page.locator('.sheet.current .pdf-page[data-status="ready"]');
  const curl = page.locator('.page-turn');
  await expect(current).toBeVisible();
  const start = Number(await current.getAttribute('data-page'));
  const rect = await current.boundingBox();
  const x = rect.x + rect.width - 6, y = rect.y + rect.height - 8;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - rect.width * .6, y - 110, { steps: 8 });
  await expect(curl).toBeVisible();
  await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.up();
  await expect(curl).toBeHidden();
  await expect(current).toHaveAttribute('data-page', String(start));
  await page.keyboard.press('ArrowRight');
  await expect(curl).toBeVisible();
  await expect(current).toHaveAttribute('data-page', String(start + 1));
  await page.locator('.page-click-zone.prev').click();
  await expect(current).toHaveAttribute('data-page', String(start));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(current).toHaveAttribute('data-page', String(start + 2));
  await expect(page.locator('.sheet.current .textLayer span').first()).toBeAttached();
  for (const theme of ['sepia', 'night']) {
    await page.getByRole('button', { name: '切换阅读灯光' }).click();
    await expect(page.locator('.reader')).toHaveClass(new RegExp(theme));
    await page.keyboard.press('ArrowRight');
    await expect(curl).toBeVisible();
    await expect(curl).toBeHidden();
  }
  await page.getByRole('button', { name: '双页摊开' }).click();
  await expect(page.locator('.spread-book')).toBeVisible();
  await page.getByRole('button', { name: '单页翻页' }).click();
  await expect(current).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.sheet.pending')).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
}

async function checkTouch(page) {
  await page.locator('.plant-pot').tap();
  await expect(page.locator('.cat-stage')).toHaveClass(/look-right/);
  await page.getByRole('button', { name: '给盆栽驱虫' }).tap();
  await page.locator('.cat-pet').tap();
  await page.getByRole('button', { name: '逗猫' }).tap();
  await expect(page.locator('.cat-stage')).toHaveClass(/playing/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.plant-pot').tap();
  await expect(page.locator('.plant-stage .feedback span')).toBeVisible();
  await page.locator('.mobile-search-btn').tap();
  await page.keyboard.type('austen');
  await expect(page.locator('.book-cover')).toHaveCount(1);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('.book-cover').tap();
  const current = page.locator('.sheet.current .pdf-page[data-status="ready"]');
  await expect(current).toBeVisible();
  const rect = await current.boundingBox();
  const start = Number(await current.getAttribute('data-page'));
  const client = await page.context().newCDPSession(page);
  const touch = (type, dx = 0) => client.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{
      x: rect.x + rect.width - 7 - dx, y: rect.y + rect.height - 10 - dx / 4,
    }],
  });
  await touch('touchStart');
  for (let i = 1; i <= 12; i++) await touch('touchMove', i * 16);
  await expect(page.locator('.page-turn')).toBeVisible();
  await touch('touchEnd');
  await expect(current).toHaveAttribute('data-page', String(start + 1));

  // Narrow screens default to single-page mode, and can opt into the open-book spread.
  await expect(page.locator('.open-overlay')).toHaveCount(0, { timeout: 10000 });
  await page.getByRole('button', { name: '双页摊开' }).click();
  await expect(page.locator('.spread-book')).toBeVisible();
  await expect(page.locator('.spread-half.right .pdf-page[data-status="ready"]')).toBeVisible({ timeout: 10000 });
  const bounds = await page.evaluate(() => {
    const last = document.querySelector('.rt-right > button:last-child').getBoundingClientRect();
    const leftPage = document.querySelector('.spread-half.left').getBoundingClientRect();
    const rightPage = document.querySelector('.spread-half.right').getBoundingClientRect();
    return { lastRight: last.right, innerW: innerWidth, docW: document.documentElement.scrollWidth, lw: leftPage.width, gap: rightPage.left - leftPage.right };
  });
  assert.ok(bounds.lastRight <= bounds.innerW, 'mobile topbar fits viewport');
  assert.ok(bounds.docW <= bounds.innerW, 'mobile spread adds no page overflow');
  assert.ok(bounds.lw > 100 && Math.abs(bounds.gap) < 2, 'mobile spread pages sit side by side');
  await page.getByRole('button', { name: '单页翻页' }).click();
  await expect(page.locator('.sheet.current')).toBeVisible();
}

try {
  const desktop = await library();
  await checkCompanions(desktop);
  await checkBooks(desktop);
  await checkCurl(desktop);
  await checkTouch(await library(true));
  assert.deepEqual(errors, []);
  console.log('PageCat library checks passed.');
} finally {
  await browser.close();
}
