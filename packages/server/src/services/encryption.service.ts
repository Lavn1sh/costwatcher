import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';

function deriveKeyBuffer(rawKey?: string): Buffer {
  if (!rawKey) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FATAL: ENCRYPTION_KEY must be configured in production to protect provider API keys.');
    }
    return crypto.createHash('sha256').update('costwatcher_dev_encryption_key_do_not_use_in_prod').digest();
  }
  // Accept a 64-character hex string directly, or derive a 32-byte key from a passphrase
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    return Buffer.from(rawKey, 'hex');
  }
  return crypto.createHash('sha256').update(rawKey).digest();
}

function getKeyBuffer(): Buffer {
  return deriveKeyBuffer(process.env.ENCRYPTION_KEY);
}

export class EncryptionService {
  /**
   * Encrypts a string using the active ENCRYPTION_KEY.
   */
  static encrypt(text: string): string {
    return this.encryptWithKeyBuffer(text, getKeyBuffer());
  }

  /**
   * Encrypts a string using an explicitly supplied key (used by key-rotation CLI).
   */
  static encryptWithKey(text: string, rawKey: string): string {
    return this.encryptWithKeyBuffer(text, deriveKeyBuffer(rawKey));
  }

  /**
   * Decrypts a previously encrypted string using the active ENCRYPTION_KEY.
   */
  static decrypt(encryptedText: string): string {
    return this.decryptWithKeyBuffer(encryptedText, getKeyBuffer());
  }

  /**
   * Decrypts a previously encrypted string using an explicitly supplied key (used by key-rotation CLI).
   */
  static decryptWithKey(encryptedText: string, rawKey: string): string {
    return this.decryptWithKeyBuffer(encryptedText, deriveKeyBuffer(rawKey));
  }

  private static encryptWithKeyBuffer(text: string, keyBuf: Buffer): string {
    const iv = crypto.randomBytes(12); // GCM standard is 12 bytes
    const cipher = crypto.createCipheriv(ALGORITHM, keyBuf, iv);

    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');

    const authTag = cipher.getAuthTag().toString('hex');

    // Format: iv:authTag:encryptedData
    return `${iv.toString('hex')}:${authTag}:${encrypted}`;
  }

  private static decryptWithKeyBuffer(encryptedText: string, keyBuf: Buffer): string {
    const parts = encryptedText.split(':');
    if (parts.length !== 3) {
      throw new Error('Invalid encrypted text format');
    }

    const iv = Buffer.from(parts[0], 'hex');
    const authTag = Buffer.from(parts[1], 'hex');
    const encryptedData = parts[2];

    const decipher = crypto.createDecipheriv(ALGORITHM, keyBuf, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  }
}
