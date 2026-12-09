import { BadRequestException } from '@nestjs/common';
import { ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES } from '@supportdesk/shared';
import { extname } from 'node:path';

/** Leading bytes of binary formats; text formats are checked for NUL bytes instead. */
const SIGNATURES: Record<string, number[][]> = {
  'image/png': [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  'image/jpeg': [[0xff, 0xd8, 0xff]],
  'image/gif': [[0x47, 0x49, 0x46, 0x38]],
  'image/webp': [[0x52, 0x49, 0x46, 0x46]],
  'application/pdf': [[0x25, 0x50, 0x44, 0x46, 0x2d]],
};
const TEXT_SNIFF_BYTES = 8192;
const MAX_FILE_NAME_LENGTH = 200;

export interface ValidatedFile {
  fileName: string;
  contentType: string;
}

/**
 * Basic upload validation: size, extension allowlist, declared content type
 * must match the extension, and the content must look like that type. The
 * stored content type comes from the allowlist, never from the client.
 */
export function validateUpload(file: Express.Multer.File | undefined): ValidatedFile {
  if (!file) throw new BadRequestException('A file is required (multipart field "file")');
  if (file.size === 0) throw new BadRequestException('File is empty');
  if (file.size > MAX_ATTACHMENT_BYTES) throw new BadRequestException('File is too large');

  const fileName = sanitizeFileName(file.originalname);
  const ext = extname(fileName).slice(1).toLowerCase();
  const contentType = ATTACHMENT_TYPES[ext];
  if (!contentType) throw new BadRequestException('File type is not allowed');
  if (file.mimetype !== contentType && !(contentType === 'text/csv' && file.mimetype === 'application/vnd.ms-excel')) {
    throw new BadRequestException('File content type does not match its extension');
  }

  const signatures = SIGNATURES[contentType];
  const looksValid = signatures
    ? signatures.some((sig) => sig.every((byte, i) => file.buffer[i] === byte))
    : !file.buffer.subarray(0, TEXT_SNIFF_BYTES).includes(0);
  if (!looksValid) throw new BadRequestException('File content does not match its type');

  return { fileName, contentType };
}

/** Strips paths and control characters; the name is only used for display and downloads. */
function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '_').trim();
  if (!cleaned || cleaned.startsWith('.')) throw new BadRequestException('Invalid file name');
  return cleaned.slice(-MAX_FILE_NAME_LENGTH);
}
