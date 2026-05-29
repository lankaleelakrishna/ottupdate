import * as crypto from 'node:crypto';
import * as fs from 'node:fs';

const ALGORITHM = 'aes-256-cbc';

// 🔐 ENCRYPTION_KEY MUST be set in .env - Never generate randomly
if (!process.env.ENCRYPTION_KEY) {
  throw new Error(
    'ENCRYPTION_KEY is required in environment variables. ' +
    'Generate a 256-bit hex key: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
  );
}
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY;

/**
 * 🔐 Encrypt file buffer using AES-256-CBC
 */
export function encryptBuffer(buffer: Buffer): { encrypted: Buffer; iv: string } {
  const iv = crypto.randomBytes(16);
  const key = Buffer.from(ENCRYPTION_KEY.padEnd(64, '0').substring(0, 64), 'hex');
  
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
  
  return {
    encrypted,
    iv: iv.toString('hex'),
  };
}

/**
 * 🔓 Decrypt buffer using AES-256-CBC + IV
 */
export function decryptBuffer(encryptedBuffer: Buffer, ivHex: string): Buffer {
  const iv = Buffer.from(ivHex, 'hex');
  const key = Buffer.from(ENCRYPTION_KEY.padEnd(64, '0').substring(0, 64), 'hex');
  
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  return Buffer.concat([decipher.update(encryptedBuffer), decipher.final()]);
}

/**
 * 🔐 Encrypt file and save to disk
 */
export function encryptFile(inputPath: string, outputPath: string): { iv: string; size: number } {
  const fileBuffer = fs.readFileSync(inputPath);
  const { encrypted, iv } = encryptBuffer(fileBuffer);
  
  fs.writeFileSync(outputPath, encrypted);
  
  return {
    iv,
    size: encrypted.length,
  };
}

/**
 * 🔓 Decrypt file stream (for progressive download)
 */
export function createDecryptStream(encryptedFilePath: string, ivHex: string) {
  const iv = Buffer.from(ivHex, 'hex');
  const key = Buffer.from(ENCRYPTION_KEY.padEnd(64, '0').substring(0, 64), 'hex');
  
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  return fs.createReadStream(encryptedFilePath).pipe(decipher);
}
