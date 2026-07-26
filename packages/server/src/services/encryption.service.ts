import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
// In a real app, this should be a strong 32-byte hex string in the environment.
// For development, we fallback to a deterministic hash of a dummy secret if not provided.
const ENCRYPTION_KEY_HEX = process.env.ENCRYPTION_KEY || crypto.createHash('sha256').update('costwatcher_dummy_encryption_key_2026').digest('hex');
const KEY_BUFFER = Buffer.from(ENCRYPTION_KEY_HEX, 'hex');

export class EncryptionService {
  /**
   * Encrypts a string and returns a hex string containing IV, Auth Tag, and Ciphertext.
   */
  static encrypt(text: string): string {
    const iv = crypto.randomBytes(12); // GCM standard is 12 bytes
    const cipher = crypto.createCipheriv(ALGORITHM, KEY_BUFFER, iv);
    
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    
    const authTag = cipher.getAuthTag().toString('hex');
    
    // Format: iv:authTag:encryptedData
    return `${iv.toString('hex')}:${authTag}:${encrypted}`;
  }

  /**
   * Decrypts a previously encrypted string.
   */
  static decrypt(encryptedText: string): string {
    const parts = encryptedText.split(':');
    if (parts.length !== 3) {
      throw new Error('Invalid encrypted text format');
    }

    const iv = Buffer.from(parts[0], 'hex');
    const authTag = Buffer.from(parts[1], 'hex');
    const encryptedData = parts[2];

    const decipher = crypto.createDecipheriv(ALGORITHM, KEY_BUFFER, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  }
}
