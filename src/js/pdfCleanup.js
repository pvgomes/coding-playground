function getPdfDescription(value) {
  return value.trim().slice(0, 255) || 'document';
}

function pdfLiteral(value) {
  const text = value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const ascii = /^[\x20-\x7E]*$/.test(text);
  if (ascii) return `(${text})`;

  let hex = 'FEFF';
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index).toString(16).padStart(4, '0');
    hex += codeUnit;
  }
  return `<${hex}>`;
}

export function formatPdfDate(date = new Date()) {
  const pad = value => String(value).padStart(2, '0');
  return `D:${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function createPdfMetadata(description, date = new Date()) {
  const title = pdfLiteral(getPdfDescription(description));
  const pdfDate = pdfLiteral(formatPdfDate(date));
  return `<<\n/Title ${title}\n/Subject ${title}\n/Author ${title}\n/CreationDate ${pdfDate}\n/ModDate ${pdfDate}\n>>`;
}

function findObjectSpans(bytes) {
  const text = new TextDecoder('latin1').decode(bytes);
  const spans = new Map();
  const objectPattern = /(\d+)\s+0\s+obj([\s\S]*?)endobj/g;
  let match;
  let maxObjectNumber = 0;

  while ((match = objectPattern.exec(text)) !== null) {
    const objectNumber = Number(match[1]);
    maxObjectNumber = Math.max(maxObjectNumber, objectNumber);
    spans.set(objectNumber, match[0]);
  }

  return { text, spans, maxObjectNumber };
}

function findTrailerValue(text, name) {
  const trailerIndex = text.toLowerCase().lastIndexOf('trailer');
  if (trailerIndex < 0) return null;
  const trailerText = text.slice(trailerIndex);
  const match = trailerText.match(new RegExp(`/${name}\\s+(\\d+)\\s+0\\s+R`, 'i'));
  return match ? Number(match[1]) : null;
}

function findMetadataObject(text, catalogObjectText) {
  if (!catalogObjectText) return null;
  const match = catalogObjectText.match(/\/Metadata\s+(\d+)\s+0\s+R/i);
  return match ? Number(match[1]) : null;
}

function stripCatalogMetadata(objectText) {
  return objectText
    .replace(/\/Metadata\s+\d+\s+0\s+R/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function addPdfMetadata(pdf, description, date = new Date()) {
  const bytes = pdf instanceof Uint8Array ? pdf : new Uint8Array(pdf);
  const header = new TextDecoder('latin1').decode(bytes.slice(0, 16));
  if (!header.startsWith('%PDF-')) {
    throw new Error('The cleaned file could not be encoded as a PDF.');
  }

  const { text, spans, maxObjectNumber } = findObjectSpans(bytes);
  if (spans.size === 0) {
    throw new Error('The PDF file could not be read.');
  }

  const rootObjectNumber = findTrailerValue(text, 'Root');
  const oldInfoObjectNumber = findTrailerValue(text, 'Info');
  const rootObjectText = rootObjectNumber ? spans.get(rootObjectNumber) : null;
  const oldMetadataObjectNumber = findMetadataObject(text, rootObjectText);

  const infoObjectNumber = oldInfoObjectNumber || maxObjectNumber + 1;
  const metadata = createPdfMetadata(description, date);
  const replacements = new Map();
  replacements.set(infoObjectNumber, `${infoObjectNumber} 0 obj\n${metadata}\nendobj`);

  if (rootObjectNumber && rootObjectText) {
    const rootBody = rootObjectText.replace(/(\d+)\s+0\s+obj([\s\S]*?)endobj/, '$2').trim();
    const cleanedRootBody = stripCatalogMetadata(rootBody);
    replacements.set(rootObjectNumber, `${rootObjectNumber} 0 obj\n${cleanedRootBody}\nendobj`);
  }

  if (oldMetadataObjectNumber) {
    replacements.set(oldMetadataObjectNumber, `${oldMetadataObjectNumber} 0 obj\n<< /Length 0 >>\nstream\n\nendstream\nendobj`);
  }

  let objectOutput = '';
  let size = 1;
  for (let objectNumber = 1; objectNumber <= maxObjectNumber + (oldInfoObjectNumber ? 0 : 1); objectNumber += 1) {
    const original = spans.get(objectNumber);
    const replacement = replacements.get(objectNumber);
    if (replacement) {
      objectOutput += `${replacement}\n`;
    } else if (original) {
      objectOutput += `${original}\n`;
    }
    if (original || replacement) size = objectNumber + 1;
  }

  const originalHeader = text.slice(0, text.indexOf('\n') + 1);
  const prefix = originalHeader.startsWith('%PDF-') ? originalHeader : '%PDF-1.4\n';
  const output = prefix + objectOutput;
  const objectsText = output;
  const xrefOffset = output.length;

  const offsets = new Map();
  let searchOffset = prefix.length;
  for (let objectNumber = 1; objectNumber < size; objectNumber += 1) {
    const original = objectNumber === infoObjectNumber
      ? replacements.get(objectNumber)
      : replacements.get(objectNumber) || spans.get(objectNumber);
    if (!original) continue;
    const offset = objectsText.indexOf(original, searchOffset);
    if (offset >= 0) {
      offsets.set(objectNumber, offset);
      searchOffset = offset + original.length;
    }
  }

  let xref = `xref\n0 ${size}\n`;
  xref += '0000000000 65535 f \n';
  for (let objectNumber = 1; objectNumber < size; objectNumber += 1) {
    const offset = offsets.get(objectNumber);
    xref += offset === undefined
      ? '0000000000 00000 f \n'
      : `${String(offset).padStart(10, '0')} 00000 n \n`;
  }

  const rootEntry = rootObjectNumber ? `/Root ${rootObjectNumber} 0 R ` : '';
  xref += `trailer\n<< /Size ${size} ${rootEntry}/Info ${infoObjectNumber} 0 R >>\n`;
  xref += `startxref\n${xrefOffset}\n%%EOF\n`;

  const finalText = output + xref;
  const result = new Uint8Array(finalText.length);
  for (let index = 0; index < finalText.length; index += 1) {
    result[index] = finalText.charCodeAt(index) & 0xff;
  }
  return result;
}

export const cleanPdfMetadata = addPdfMetadata;
