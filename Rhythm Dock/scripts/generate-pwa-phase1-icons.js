'use strict';
const path = require('node:path');
const sharp = require('sharp');
const root = path.resolve(__dirname, '../pwa/phase1');
(async () => {
  for (const size of [192,512]) await sharp(path.join(root,'icon.svg')).resize(size,size).png().toFile(path.join(root,`icon-${size}.png`));
  await sharp(path.join(root,'icon.svg')).flatten({background:'#101722'}).resize(512,512).png().toFile(path.join(root,'icon-maskable.png'));
  console.log('Generated local PWA lab icons.');
})().catch(error => {console.error(error); process.exitCode = 1;});
