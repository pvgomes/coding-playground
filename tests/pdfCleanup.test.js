import { createPdfMetadata, formatPdfDate, addPdfMetadata } from '../src/js/pdfCleanup.js';

describe('PDF metadata cleanup', () => {
  it('creates PDF metadata with title, subject, author, and dates', () => {
    const date = new Date(2025, 0, 2, 3, 4, 5);
    const metadata = createPdfMetadata('Release notes', date);

    expect(metadata).to.contain('/Title (Release notes)');
    expect(metadata).to.contain('/Subject (Release notes)');
    expect(metadata).to.contain('/Author (Release notes)');
    expect(metadata).to.contain(`/CreationDate (${formatPdfDate(date)})`);
    expect(metadata).to.contain(`/ModDate (${formatPdfDate(date)})`);
  });

  it('replaces PDF metadata and removes catalog metadata references', () => {
    const source = `%PDF-1.4
1 0 obj
<< /Type /Catalog /Metadata 3 0 R >>
endobj
2 0 obj
<< /Title (Old title) /Author (Old author) >>
endobj
3 0 obj
<< /Type /Metadata /Subtype /XML /Length 20 >>
stream
<xmp>Old title</xmp>
endstream
endobj
xref
0 4
0000000000 65535 f
0000000009 00000 n
0000000090 00000 n
0000000180 00000 n
trailer
<< /Size 4 /Root 1 0 R /Info 2 0 R >>
startxref
100
%%EOF`;

    const cleaned = addPdfMetadata(new TextEncoder().encode(source), 'New title', new Date(2025, 0, 2, 3, 4, 5));
    const text = new TextDecoder('latin1').decode(cleaned);

    expect(text.startsWith('%PDF-1.4')).to.equal(true);
    expect(text).to.contain('/Title (New title)');
    expect(text).to.not.contain('Old title');
    expect(text).to.not.contain('Old author');
    expect(text).to.not.match(/\/Metadata\s+\d+\s+0\s+R/i);
    expect(text).to.contain('/Root 1 0 R');
    expect(text).to.contain('/Info 2 0 R');
    expect(text).to.contain('startxref');
  });

  it('rejects non-PDF input', () => {
    expect(() => addPdfMetadata(new TextEncoder().encode('not a pdf'), 'title'))
      .to.throw('The cleaned file could not be encoded as a PDF.');
  });
});
