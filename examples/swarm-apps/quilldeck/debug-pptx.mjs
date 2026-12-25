import JSZip from 'jszip';
import { readFileSync } from 'node:fs';

const buffer = readFileSync('tests/fixtures/pptx/shapes.pptx');
const zip = new JSZip();
await zip.loadAsync(buffer);

console.log('Files in zip:');
const files = Object.keys(zip.files);
for (const file of files) {
  console.log(`  ${file}`);
}

const presXml = await zip.file('ppt/presentation.xml').async('text');
console.log('\npresentation.xml:');
console.log(presXml);

const slide1Xml = await zip.file('ppt/slides/slide1.xml').async('text');
console.log('\nslide1.xml:');
console.log(slide1Xml);
