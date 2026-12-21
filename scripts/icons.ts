// Draws the app icons from brand/logo.svg. Run it again whenever the logo changes:
//   node scripts/icons.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const logo = readFileSync('brand/logo.svg', 'utf8');
const out = 'src/web/public';
const browser = await chromium.launch();
const page = await browser.newPage();

async function draw(size: number, { background = 'transparent', padding = 0 } = {}) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>body{margin:0;background:${background}}svg{display:block;box-sizing:border-box;` +
      `width:${size}px;height:${size}px;padding:${size * padding}px}</style>${logo}`,
  );
  return page.screenshot({ omitBackground: background === 'transparent' });
}

/** An .ico file is a small header followed by an ordinary PNG. */
function ico(png: Buffer, size: number): Buffer {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  header.writeUInt8(size, 6);
  header.writeUInt8(size, 7);
  header.writeUInt16LE(1, 10);
  header.writeUInt16LE(32, 12);
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(header.length, 18);
  return Buffer.concat([header, png]);
}

const PAPER = '#fff4ee';
writeFileSync(`${out}/icon-192.png`, await draw(192));
writeFileSync(`${out}/icon-512.png`, await draw(512));
// Phones crop these to a circle or a rounded square, so the drawing stays clear of the edges.
writeFileSync(
  `${out}/icon-maskable-512.png`,
  await draw(512, { background: PAPER, padding: 0.16 }),
);
writeFileSync(`${out}/apple-touch-icon.png`, await draw(180, { background: PAPER, padding: 0.12 }));
writeFileSync(`${out}/favicon.ico`, ico(await draw(32), 32));
await browser.close();
