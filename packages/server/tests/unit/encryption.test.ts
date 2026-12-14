import { describe, it, expect, afterEach } from 'vitest';
import { EncryptionService } from '../../src/services/encryption.service';

describe('EncryptionService', () => {
  const originalKey = process.env.ENCRYPTION_KEY;
  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = originalKey;
    if (originalEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnv;
  });

  it('encrypts and decrypts secrets round-trip with unique IVs', () => {
    process.env.ENCRYPTION_KEY = 'a'.repeat(64);
    const plaintext = 'sk-proj-test-secret-key-9999';

    const enc1 = EncryptionService.encrypt(plaintext);
    const enc2 = EncryptionService.encrypt(plaintext);

    expect(enc1).not.toBe(enc2); // Random 12-byte IV per encryption
    expect(enc1.split(':')).toHaveLength(3);
    expect(EncryptionService.decrypt(enc1)).toBe(plaintext);
    expect(EncryptionService.decrypt(enc2)).toBe(plaintext);
  });

  it('supports arbitrary passphrase strings by deriving a 32-byte key', () => {
    process.env.ENCRYPTION_KEY = 'my-strong-passphrase-not-hex';
    const encrypted = EncryptionService.encrypt('sk-ant-api03-example');
    expect(EncryptionService.decrypt(encrypted)).toBe('sk-ant-api03-example');
  });

  it('rejects tampered ciphertext via GCM auth tag', () => {
    process.env.ENCRYPTION_KEY = 'b'.repeat(64);
    const encrypted = EncryptionService.encrypt('sk-secret');
    const [iv, tag, data] = encrypted.split(':');
    const flippedLastByte = (parseInt(data.slice(-2), 16) ^ 0xff).toString(16).padStart(2, '0');
    const tampered = `${iv}:${tag}:${data.slice(0, -2)}${flippedLastByte}`;

    expect(() => EncryptionService.decrypt(tampered)).toThrow();
  });

  it('rejects malformed ciphertext formats', () => {
    expect(() => EncryptionService.decrypt('not-valid-format')).toThrow('Invalid encrypted text format');
  });

  it('fails fast in production when ENCRYPTION_KEY is missing', () => {
    delete process.env.ENCRYPTION_KEY;
    process.env.NODE_ENV = 'production';
    expect(() => EncryptionService.encrypt('sk-secret')).toThrow(/ENCRYPTION_KEY/);
  });
});
