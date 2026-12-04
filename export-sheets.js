const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const WIDTH = 2000;
const HEIGHT = 2500;

const SHEETS = [
  {
    html: 'sheet-sfw.html',
    png: 'snoutin8bits-prices-sfw.png',
    pdf: 'snoutin8bits-prices-sfw.pdf',
  },
  {
    html: 'sheet-nsfw.html',
    png: 'snoutin8bits-prices-nsfw.png',
    pdf: 'snoutin8bits-prices-nsfw.pdf',
  },
];

async function renderSheet(context, sheet) {
  const htmlPath = path.resolve(__dirname, sheet.html);
  if (!fs.existsSync(htmlPath)) {
    return;
  }

  const pngPath = path.resolve(__dirname, sheet.png);
  const pdfPath = path.resolve(__dirname, sheet.pdf);
  const page = await context.newPage();

  try {
    await page.goto(pathToFileURL(htmlPath).href, {
      waitUntil: 'networkidle',
    });

    await page.evaluate(async () => {
      await document.fonts.ready;
      const images = Array.from(document.images);
      await Promise.all(
        images.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise((resolve, reject) => {
                img.addEventListener('load', resolve, { once: true });
                img.addEventListener('error', reject, { once: true });
              })
        )
      );
    });

    const diagnostics = await page.evaluate(() => {
      const faces = Array.from(document.fonts).map((f) => ({
        family: f.family.replace(/['"]/g, ''),
        weight: f.weight,
        status: f.status,
      }));
      const loaded = faces.filter((f) => f.status === 'loaded');
      return {
        totalFaces: faces.length,
        loadedCount: loaded.length,
        silkscreenLoaded: loaded.some((f) => f.family === 'Silkscreen'),
        spaceGroteskLoaded: loaded.some((f) => f.family === 'Space Grotesk'),
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
      };
    });

    console.log(`[${sheet.html}] diagnostics:`, diagnostics);
    if (!diagnostics.silkscreenLoaded || !diagnostics.spaceGroteskLoaded) {
      throw new Error(`Google Fonts did not load for ${sheet.html}`);
    }

    await page.screenshot({
      path: pngPath,
      type: 'png',
      fullPage: false,
      clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT },
    });

    await page.emulateMedia({ media: 'screen' });
    await page.pdf({
      path: pdfPath,
      width: `${WIDTH}px`,
      height: `${HEIGHT}px`,
      printBackground: true,
      margin: { top: '0px', right: '0px', bottom: '0px', left: '0px' },
      pageRanges: '1',
    });

    console.log(`Exported PNG: ${pngPath}`);
    console.log(`Exported PDF: ${pdfPath}`);
  } finally {
    await page.close();
  }
}

async function exportAll() {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--font-render-hinting=none'],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: 1,
    });

    for (const sheet of SHEETS) {
      await renderSheet(context, sheet);
    }
  } finally {
    await browser.close();
  }
}

exportAll().catch((err) => {
  console.error('Export failed:', err);
  process.exit(1);
});
