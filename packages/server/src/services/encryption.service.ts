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
   * When `ENCRYPTION_KEY_ID` is set (e.g. KMS key version), outputs versioned format `v2:<keyId>:<iv>:<authTag>:<ciphertext>`;
   * otherwise outputs standard `<iv>:<authTag>:<ciphertext>` for backward compatibility.
   */
  static encrypt(text: string): string {
    const keyId = process.env.ENCRYPTION_KEY_ID?.trim();
    const raw = this.encryptWithKeyBuffer(text, getKeyBuffer());
    return keyId ? `v2:${keyId}:${raw}` : raw;
  }

  /**
   * Encrypts a string using an explicitly supplied key (used by key-rotation CLI).
   */
  static encryptWithKey(text: string, rawKey: string, keyId?: string): string {
    const raw = this.encryptWithKeyBuffer(text, deriveKeyBuffer(rawKey));
    return keyId ? `v2:${keyId}:${raw}` : raw;
  }

  /**
   * Decrypts a previously encrypted string using `ENCRYPTION_KEY`, falling back seamlessly
   * to `ENCRYPTION_KEY_PREVIOUS` when set to enable zero-downtime key rotation across replicas.
   */
  static decrypt(encryptedText: string): string {
    try {
      return this.decryptWithKeyBuffer(encryptedText, getKeyBuffer());
    } catch (primaryErr) {
      const previousKey = process.env.ENCRYPTION_KEY_PREVIOUS?.trim();
      if (previousKey) {
        return this.decryptWithKeyBuffer(encryptedText, deriveKeyBuffer(previousKey));
      }
      throw primaryErr;
    }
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
    let ivHex: string;
    let authTagHex: string;
    let encryptedData: string;

    if (parts.length === 5 && parts[0] === 'v2') {
      // Format: v2:<keyId>:<iv>:<authTag>:<encryptedData>
      ivHex = parts[2];
      authTagHex = parts[3];
      encryptedData = parts[4];
    } else if (parts.length === 3) {
      // Legacy / standard format: <iv>:<authTag>:<encryptedData>
      ivHex = parts[0];
      authTagHex = parts[1];
      encryptedData = parts[2];
    } else {
      throw new Error('Invalid encrypted text format');
    }

    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');

    const decipher = crypto.createDecipheriv(ALGORITHM, keyBuf, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  }
}
