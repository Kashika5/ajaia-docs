// Converts uploaded files (.txt, .md, .docx) into sanitized HTML plus a suggested title.
const path = require('node:path');
const mammoth = require('mammoth');
const { marked } = require('marked');
const sanitizeHtml = require('sanitize-html');

const SUPPORTED = ['.txt', '.md', '.docx'];
const MAX_BYTES = 5 * 1024 * 1024;

// Allow only tags the editor can represent; strips scripts, handlers, etc.
const SANITIZE_OPTIONS = {
  allowedTags: ['h1', 'h2', 'h3', 'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'blockquote', 'a'],
  allowedAttributes: { a: ['href'] },
  allowedSchemes: ['http', 'https', 'mailto'],
};

function sanitize(html) {
  return sanitizeHtml(html || '', SANITIZE_OPTIONS);
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

class ImportError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

async function importFile(originalName, buffer) {
  const ext = path.extname(originalName || '').toLowerCase();
  if (!SUPPORTED.includes(ext)) {
    throw new ImportError(`Unsupported file type "${ext || 'unknown'}". Supported: ${SUPPORTED.join(', ')}`);
  }
  if (!buffer || buffer.length === 0) throw new ImportError('The uploaded file is empty.');
  if (buffer.length > MAX_BYTES) throw new ImportError('File is too large (max 5 MB).', 413);

  let html;
  if (ext === '.txt') {
    const text = buffer.toString('utf8').replace(/\r\n/g, '\n');
    html = text
      .split(/\n{2,}/)
      .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
      .join('');
  } else if (ext === '.md') {
    html = marked.parse(buffer.toString('utf8'), { async: false });
  } else {
    try {
      const result = await mammoth.convertToHtml({ buffer });
      html = result.value;
    } catch {
      throw new ImportError('Could not read this .docx file. It may be corrupt.');
    }
  }
  const clean = sanitize(html);
  const title = path.basename(originalName, ext).trim() || 'Imported document';
  return { title, html: clean };
}

module.exports = { importFile, sanitize, ImportError, SUPPORTED, MAX_BYTES };
