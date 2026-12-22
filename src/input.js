/** Bytes -> text. PowerShell's `>` writes UTF-16, so that is supported next to UTF-8. */
export function decode(bytes) {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  try {
    return { text: new TextDecoder(encoding, { fatal: true }).decode(bytes), encoding, valid: true };
  } catch (error) {
    if (error.code !== 'ERR_ENCODING_INVALID_ENCODED_DATA') throw error;
    return { text: new TextDecoder(encoding).decode(bytes), encoding, valid: false };
  }
}

/** Rough on purpose: UTF-8 bytes / 4. Real tokenizers differ by model. */
export const estimateTokens = (text) => Math.ceil(Buffer.byteLength(text) / 4);
