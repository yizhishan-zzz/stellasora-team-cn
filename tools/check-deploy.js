/** 发布后检查 Cloudflare Pages 是否已切到本地刚推送的 React 构建（只读 HTTPS，不写任何数据）。 */
const https = require('https');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const BASE = process.env.SS_SITE_URL || 'https://stellasora-team-cn.pages.dev';
const WAIT = Number(process.argv[2] || 180);
const local = JSON.parse(fs.readFileSync(path.join(ROOT, 'release-manifest.json'), 'utf8'));
function get(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'stellasora-release-check/1.0', 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
        res.resume(); return resolve(get(new URL(res.headers.location, url).toString(), redirects + 1));
      }
      const chunks = []; res.on('data', c => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject); req.setTimeout(20000, () => req.destroy(new Error('timeout')));
  });
}
(async () => {
  const started = Date.now(); let last = '';
  while (Date.now() - started <= WAIT * 1000) {
    try {
      const stamp = Date.now();
      const remote = await get(BASE + '/release-manifest.json?t=' + stamp);
      let info = null; try { info = JSON.parse(remote.body); } catch {}
      if (info && info.entry === local.entry && info.indexSha256 === local.indexSha256) {
        const html = await get(BASE + '/?t=' + stamp);
        if (html.status === 200 && html.body.includes(local.entry) && html.body.includes('app-boot')) {
          console.log('[OK] Live site is serving this build: ' + local.entry);
          console.log('[OK] Entry SHA256 ' + local.indexSha256.slice(0, 16) + '...');
          return;
        }
        last = 'manifest matched but HTML is stale';
      } else last = info ? 'live=' + (info.entry || 'unknown') : 'HTTP ' + remote.status;
    } catch (e) { last = e.message; }
    console.log('[WAIT] Cloudflare Pages is still deploying (' + last + ') ...');
    await new Promise(r => setTimeout(r, 5000));
  }
  console.error('[X] Live site did not match this release within ' + WAIT + 's: ' + last);
  process.exitCode = 1;
})();
