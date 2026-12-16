// P!TCH build: stitches src/ into one self-contained HTML file per target.
//   node build.js
// Outputs:
//   docs/index.html          -> the online game (GitHub Pages: main branch, /docs folder)
//   dist/pitch-artifact.html -> the Claude artifact copy (Practice mode only; artifacts block WebSockets)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SRC = path.join(__dirname, 'src');
const ORDER = ['config.js', 'content.js', 'engine.js', 'net.js', 'ui-core.js', 'music.js', 'narrator.js', 'ui-tv.js', 'ui-phone.js', 'tutorial.js', 'app.js'];
const read = f => fs.readFileSync(path.join(SRC, f), 'utf8').replace(/\n+$/, '') + '\n';
// Images in src/assets are inlined as data URLs so each build stays one self-contained file.
const asset = f => 'data:image/' + (f.endsWith('.webp') ? 'webp' : 'png') + ';base64,' + fs.readFileSync(path.join(SRC, 'assets', f)).toString('base64');
// A fingerprint of the game code. The online page compares it with docs/version.json to spot a newer release.
const BUILD = crypto.createHash('sha1').update(ORDER.map(read).join('') + read('style.css')).digest('hex').slice(0, 10);
const ASSETS = { logo: asset('logo.webp'), wordmark: asset('wordmark.webp'), icon: asset('icon-64.png'), touchIcon: asset('icon-180.png') };

function bundle(artifact) {
  const js = ORDER.map(f => {
    let code = read(f);
    if (f === 'config.js' && artifact) code = code.replace('artifact: false', 'artifact: true');
    return `/* ===== ${f} ===== */\n${code}`;
  }).join('\n');
  const assets = `/* ===== assets ===== */\nwindow.PITCH = window.PITCH || {};\nwindow.PITCH.assets = { logo: '${ASSETS.logo}', wordmark: '${ASSETS.wordmark}' };\nwindow.PITCH.build = '${BUILD}';\n`;
  const head = [
    '<title>P!TCH Party Game</title>',
    '<meta name="description" content="Do you have what it takes to sell the impossible, learn about your prospect, and survive their objections? A party game for 3 to 20+ players.">',
    '<meta property="og:title" content="P!TCH Party Game">',
    '<meta property="og:description" content="Do you have what it takes to sell the impossible, learn about your prospect, and survive their objections? A party game for 3 to 20+ players.">',
    '<meta name="claude:viewport-fit-sides" content="cover">',
    `<link rel="icon" type="image/png" href="${ASSETS.icon}">`,
    `<link rel="apple-touch-icon" href="${ASSETS.touchIcon}">`,
    '<link rel="preconnect" href="https://fonts.googleapis.com">',
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
    '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Rubik:wght@400;500;600;700;800&display=swap">',
    `<style>\n${read('style.css')}\n</style>`
  ].join('\n');
  const body = [
    '<div id="app"></div>',
    '<noscript>P!TCH needs JavaScript turned on.</noscript>',
    '<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js" async></script>',
    `<script>\n${assets}\n${js}\n/* ${artifact ? 'artifact' : 'site'} build */\n</script>`
  ].join('\n');
  if (artifact) return `${head}\n\n${body}\n`; // the artifact service adds its own page skeleton
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n${head}\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
}

for (const [file, artifact] of [['docs/index.html', false], ['dist/pitch-artifact.html', true]]) {
  const out = path.join(__dirname, file);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, bundle(artifact));
  console.log('built', file, (fs.statSync(out).size / 1024).toFixed(1) + ' KB');
}
fs.writeFileSync(path.join(__dirname, 'docs/version.json'), JSON.stringify({ build: BUILD }) + '\n');
// background music tracks are served next to the page (too big to inline)
const musicSrc = path.join(__dirname, 'src/music'), musicOut = path.join(__dirname, 'docs/music');
fs.mkdirSync(musicOut, { recursive: true });
fs.readdirSync(musicSrc).filter((f) => f.endsWith('.m4a')).forEach((f) => fs.copyFileSync(path.join(musicSrc, f), path.join(musicOut, f)));
// narrator lines, same idea
const voxSrc = path.join(__dirname, 'src/vox'), voxOut = path.join(__dirname, 'docs/vox');
fs.mkdirSync(voxOut, { recursive: true });
fs.readdirSync(voxSrc).filter((f) => f.endsWith('.m4a')).forEach((f) => fs.copyFileSync(path.join(voxSrc, f), path.join(voxOut, f)));
console.log('build', BUILD);
