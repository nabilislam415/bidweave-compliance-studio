export const acceptedDocuments = '.txt,.pdf,.docx';
const types: Record<string, string> = {
  txt: 'text/plain',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
const extension = (file: File) => file.name.toLowerCase().split('.').pop() ?? '';
export const documentType = (file: File) => types[extension(file)] ?? 'text/plain';

/** Extracts readable text in the browser. Scans have no text and are refused instead of being guessed. */
export async function readDocument(file: File): Promise<string> {
  if (file.size > 10 * 1024 * 1024) throw new Error('Files must be 10 MB or smaller.');
  const kind = extension(file);
  if (!types[kind]) throw new Error('Use a TXT, Word (DOCX) or text-readable PDF file.');
  if (kind === 'txt') return file.text();
  let result = '';
  if (kind === 'docx') {
    const mammoth = await import('mammoth');
    result = (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value.replace(/\n{3,}/g, '\n\n').trim();
  } else {
    const pdfjs = await import('pdfjs-dist');
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    for (let n = 1; n <= pdf.numPages; n++) {
      const content = await (await pdf.getPage(n)).getTextContent();
      result += `\n[Page ${n}]\n` + content.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : ' ') : '')).join('');
    }
  }
  if (result.replace(/\[Page \d+\]/g, '').trim().length < 20) throw new Error('No readable text was found. This may be a scan. Paste a transcription instead.');
  return result;
}
