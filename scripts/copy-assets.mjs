// Copies the PDF and OCR engines out of node_modules into public/, so they are served from this app and work offline.
import { cpSync, mkdirSync, rmSync, readdirSync, existsSync } from 'node:fs';
const out = 'public';
rmSync(`${out}/ocr`, { recursive: true, force: true });
rmSync(`${out}/pdfjs`, { recursive: true, force: true });
mkdirSync(`${out}/ocr/lang`, { recursive: true });
cpSync('node_modules/tesseract.js/dist/worker.min.js', `${out}/ocr/worker.min.js`);
for (const f of readdirSync('node_modules/tesseract.js-core')) if (/^tesseract-core.*lstm\.wasm\.js$/.test(f)) cpSync(`node_modules/tesseract.js-core/${f}`, `${out}/ocr/${f}`);
const lang = 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz';
if (!existsSync(lang)) throw new Error('English OCR data is missing; run npm install');
cpSync(lang, `${out}/ocr/lang/eng.traineddata.gz`);
cpSync('node_modules/pdfjs-dist/wasm', `${out}/pdfjs/wasm`, { recursive: true });
console.log('copied OCR and PDF assets to public/');
