import { hashPassword, verifyPassword } from '../../src/auth/password';

describe('password hashing', () => {
  it('verifies the original password only and rejects tampered or foreign hashes', async () => {
    const stored = await hashPassword('Correct horse 1!');
    const again = await hashPassword('Correct horse 1!');

    expect(stored).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(again).not.toBe(stored); // random salt per hash
    expect(await verifyPassword('Correct horse 1!', stored)).toBe(true);
    expect(await verifyPassword('correct horse 1!', stored)).toBe(false);

    const parts = stored.split('$');
    parts[5] = Buffer.alloc(64).toString('base64');
    expect(await verifyPassword('Correct horse 1!', parts.join('$'))).toBe(false);
    expect(await verifyPassword('Correct horse 1!', '$2b$10$bcrypt-style-hash')).toBe(false);
  });
});
