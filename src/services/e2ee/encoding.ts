const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const BASE64_LOOKUP = (() => {
  const table = new Int16Array(256).fill(-1);
  for (let i = 0; i < BASE64_CHARS.length; i += 1) {
    table[BASE64_CHARS.charCodeAt(i)] = i;
  }
  table['='.charCodeAt(0)] = -2;
  return table;
})();

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const length = bytes.length;
  let output = '';

  for (let i = 0; i < length; i += 3) {
    const byte0 = bytes[i];
    const hasByte1 = i + 1 < length;
    const hasByte2 = i + 2 < length;
    const byte1 = hasByte1 ? bytes[i + 1] : 0;
    const byte2 = hasByte2 ? bytes[i + 2] : 0;

    output += BASE64_CHARS[byte0 >> 2];
    output += BASE64_CHARS[((byte0 & 0x03) << 4) | (byte1 >> 4)];
    output += hasByte1
      ? BASE64_CHARS[((byte1 & 0x0f) << 2) | (byte2 >> 6)]
      : '=';
    output += hasByte2 ? BASE64_CHARS[byte2 & 0x3f] : '=';
  }

  return output;
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const byteLength = Math.max(
    0,
    Math.floor((clean.length * 3) / 4) - padding
  );
  const bytes = new Uint8Array(byteLength);

  let byteIndex = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const enc0 = BASE64_LOOKUP[clean.charCodeAt(i)];
    const enc1 = BASE64_LOOKUP[clean.charCodeAt(i + 1)] ?? -1;
    const enc2 = BASE64_LOOKUP[clean.charCodeAt(i + 2)] ?? -1;
    const enc3 = BASE64_LOOKUP[clean.charCodeAt(i + 3)] ?? -1;

    if (enc0 < 0 || enc1 < 0) {
      throw new Error('Invalid base64 input');
    }

    if (byteIndex < byteLength) {
      bytes[byteIndex] = (enc0 << 2) | (enc1 >> 4);
      byteIndex += 1;
    }
    if (enc2 >= 0 && byteIndex < byteLength) {
      bytes[byteIndex] = ((enc1 & 0x0f) << 4) | (enc2 >> 2);
      byteIndex += 1;
    }
    if (enc3 >= 0 && byteIndex < byteLength) {
      bytes[byteIndex] = ((enc2 & 0x03) << 6) | enc3;
      byteIndex += 1;
    }
  }

  return bytes.buffer;
}

export function binaryStringToBase64(binary: string): string {
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i) & 0xff;
  }
  return arrayBufferToBase64(bytes.buffer);
}

export function base64ToBinaryString(base64: string): string {
  const bytes = new Uint8Array(base64ToArrayBuffer(base64));
  const chunkSize = 0x8000;
  let output = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    output += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return output;
}

export function utf8ToArrayBuffer(text: string): ArrayBuffer {
  const bytes: number[] = [];

  for (let i = 0; i < text.length; i += 1) {
    let code = text.charCodeAt(i);

    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        bytes.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f)
        );
        i += 1;
      } else {
        bytes.push(0xef, 0xbf, 0xbd);
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      bytes.push(0xef, 0xbf, 0xbd);
    } else {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }

  return new Uint8Array(bytes).buffer;
}

export function arrayBufferToUtf8(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let output = '';
  let i = 0;

  while (i < bytes.length) {
    const byte0 = bytes[i];
    let codePoint: number;
    let extraBytes: number;

    if (byte0 < 0x80) {
      codePoint = byte0;
      extraBytes = 0;
    } else if ((byte0 & 0xe0) === 0xc0) {
      codePoint = byte0 & 0x1f;
      extraBytes = 1;
    } else if ((byte0 & 0xf0) === 0xe0) {
      codePoint = byte0 & 0x0f;
      extraBytes = 2;
    } else if ((byte0 & 0xf8) === 0xf0) {
      codePoint = byte0 & 0x07;
      extraBytes = 3;
    } else {
      output += '\uFFFD';
      i += 1;
      continue;
    }

    if (i + extraBytes >= bytes.length) {
      output += '\uFFFD';
      break;
    }

    let valid = true;
    for (let j = 1; j <= extraBytes; j += 1) {
      const next = bytes[i + j];
      if ((next & 0xc0) !== 0x80) {
        valid = false;
        break;
      }
      codePoint = (codePoint << 6) | (next & 0x3f);
    }

    if (!valid) {
      output += '\uFFFD';
      i += 1;
      continue;
    }

    if (codePoint > 0x10ffff) {
      output += '\uFFFD';
    } else if (codePoint > 0xffff) {
      const adjusted = codePoint - 0x10000;
      output += String.fromCharCode(
        0xd800 + (adjusted >> 10),
        0xdc00 + (adjusted & 0x3ff)
      );
    } else {
      output += String.fromCharCode(codePoint);
    }

    i += extraBytes + 1;
  }

  return output;
}
