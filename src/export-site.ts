import fs from 'fs';
import path from 'path';

/**
 * Prepares a self-contained static `site` directory for zero-server hosting
 * (GitHub Pages, Cloudflare Pages, Netlify, Vercel, or local file sharing).
 */
function copyRecursive(src: string, dest: string) {
  if (!fs.existsSync(src)) return;
  const stats = fs.statSync(src);
  if (stats.isDirectory()) {
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    for (const child of fs.readdirSync(src)) {
      copyRecursive(path.join(src, child), path.join(dest, child));
    }
  } else {
    const parent = path.dirname(dest);
    if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

export async function exportSite(quiet: boolean = false): Promise<void> {
  const rootDir = process.cwd();
  const siteDir = path.join(rootDir, 'site');

  if (!quiet) console.log('[Export] Preparing static website package in ./site...');

  if (fs.existsSync(siteDir)) {
    fs.rmSync(siteDir, { recursive: true, force: true });
  }
  fs.mkdirSync(siteDir, { recursive: true });

  // 1. Copy public assets (HTML, styles, scripts)
  const publicDir = path.join(rootDir, 'public');
  if (fs.existsSync(publicDir)) {
    if (!quiet) console.log('[Export] Copying web app interface...');
    copyRecursive(publicDir, siteDir);
  }

  // 2. Copy data JSON files (manifest, comparison facts, extracted texts)
  const dataDest = path.join(siteDir, 'data');
  fs.mkdirSync(dataDest, { recursive: true });
  const dataFiles = ['manifest.json', 'comparison_facts.json', 'extracted_texts.json'];
  for (const f of dataFiles) {
    const srcPath = path.join(rootDir, 'data', f);
    if (fs.existsSync(srcPath)) {
      fs.copyFileSync(srcPath, path.join(dataDest, f));
      if (!quiet) console.log(`[Export] Copied data/${f}`);
    }
  }

  // 3. Copy downloaded PDFs
  const downloadsSrc = path.join(rootDir, 'downloads');
  const downloadsDest = path.join(siteDir, 'downloads');
  if (fs.existsSync(downloadsSrc)) {
    if (!quiet) console.log('[Export] Copying downloaded PDFs...');
    copyRecursive(downloadsSrc, downloadsDest);
  }

  if (!quiet) {
    console.log('\n[Export] SUCCESS! Static site generated at ./site');
    console.log('[Export] This folder contains everything needed to run in any browser without a backend server.');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  exportSite().catch((err) => {
    console.error('[Export] Error generating site:', err);
    process.exit(1);
  });
}
