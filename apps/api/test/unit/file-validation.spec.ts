import { BadRequestException } from '@nestjs/common';
import { validateUpload } from '../../src/attachments/file-validation';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const file = (originalname: string, mimetype: string, buffer: Buffer) =>
  ({ originalname, mimetype, buffer, size: buffer.length }) as Express.Multer.File;

describe('validateUpload', () => {
  it('rejects disguised or disallowed files and strips client paths from accepted names', () => {
    // Windows executable renamed to .png: extension and declared type match, content does not.
    const exe = Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'latin1');
    expect(() => validateUpload(file('invoice.png', 'image/png', exe))).toThrow(BadRequestException);
    expect(() => validateUpload(file('tool.exe', 'application/octet-stream', exe))).toThrow('File type is not allowed');
    expect(() => validateUpload(file('shot.png', 'image/jpeg', PNG))).toThrow('does not match its extension');
    expect(() => validateUpload(file('.png', 'image/png', PNG))).toThrow('Invalid file name');
    expect(() => validateUpload(undefined)).toThrow(BadRequestException);

    expect(validateUpload(file('..\\..\\etc/evil<name>.png', 'image/png', PNG))).toEqual({
      fileName: 'evil_name_.png',
      contentType: 'image/png',
    });
  });
});
