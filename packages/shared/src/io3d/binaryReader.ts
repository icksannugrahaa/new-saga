/**
 * Pure little-endian binary reader matching Lost Saga's ioBinaryStream.
 * Zero DOM / Node dependencies so it runs in browser, server, and tests.
 */
export class IoBinaryReader {
  private readonly view: DataView;
  private readonly bytes: Uint8Array;
  private pos = 0;

  constructor(buffer: ArrayBufferLike, byteOffset = 0, byteLength?: number) {
    const length = byteLength ?? buffer.byteLength - byteOffset;
    this.view = new DataView(buffer, byteOffset, length);
    this.bytes = new Uint8Array(buffer, byteOffset, length);
  }

  get remaining(): number {
    return this.view.byteLength - this.pos;
  }

  tell(): number {
    return this.pos;
  }

  seek(position: number): void {
    if (position < 0 || position > this.view.byteLength) {
      throw new RangeError(
        `Seek out of bounds: ${position} (length ${this.view.byteLength})`
      );
    }
    this.pos = position;
  }

  skip(count: number): void {
    this.seek(this.pos + count);
  }

  private ensureAvailable(count: number): void {
    if (count < 0 || this.pos + count > this.view.byteLength) {
      throw new RangeError(
        `Read out of bounds at offset ${this.pos}: need ${count} bytes, have ${this.remaining}`
      );
    }
  }

  readBytes(count: number): Uint8Array {
    this.ensureAvailable(count);
    const slice = this.bytes.subarray(this.pos, this.pos + count);
    this.pos += count;
    return slice;
  }

  readToken4(): string {
    const raw = this.readBytes(4);
    let out = "";
    for (let i = 0; i < 4; i++) {
      out += String.fromCharCode(raw[i]);
    }
    return out;
  }

  readInt32(): number {
    this.ensureAvailable(4);
    const v = this.view.getInt32(this.pos, true);
    this.pos += 4;
    return v;
  }

  readUint32(): number {
    this.ensureAvailable(4);
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }

  readUint16(): number {
    this.ensureAvailable(2);
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }

  readFloat32(): number {
    this.ensureAvailable(4);
    const v = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }

  /**
   * Matches ioBinaryStream::ReadString: int32 length prefix followed by raw bytes.
   * Strips any trailing null bytes and decodes as UTF-8.
   */
  readString(): string {
    const len = this.readInt32();
    if (len <= 0) return "";
    const raw = this.readBytes(len);
    let end = raw.length;
    while (end > 0 && raw[end - 1] === 0) {
      end--;
    }
    if (end === 0) return "";
    const slice = raw.subarray(0, end);
    // Pure UTF-8/ASCII byte decode without DOM/Node ambient globals.
    let str = "";
    for (let i = 0; i < slice.length; ) {
      const b0 = slice[i];
      if (b0 < 0x80) {
        str += String.fromCharCode(b0);
        i += 1;
      } else if ((b0 & 0xe0) === 0xc0 && i + 1 < slice.length) {
        const cp = ((b0 & 0x1f) << 6) | (slice[i + 1] & 0x3f);
        str += String.fromCharCode(cp);
        i += 2;
      } else if ((b0 & 0xf0) === 0xe0 && i + 2 < slice.length) {
        const cp =
          ((b0 & 0x0f) << 12) |
          ((slice[i + 1] & 0x3f) << 6) |
          (slice[i + 2] & 0x3f);
        str += String.fromCharCode(cp);
        i += 3;
      } else {
        str += String.fromCharCode(b0);
        i += 1;
      }
    }
    return str;
  }

  readVec2(): [number, number] {
    return [this.readFloat32(), this.readFloat32()];
  }

  readVec3(): [number, number, number] {
    return [this.readFloat32(), this.readFloat32(), this.readFloat32()];
  }

  readQuat(): [number, number, number, number] {
    return [
      this.readFloat32(),
      this.readFloat32(),
      this.readFloat32(),
      this.readFloat32(),
    ];
  }

  readMat4(): Float32Array {
    const m = new Float32Array(16);
    for (let i = 0; i < 16; i++) {
      m[i] = this.readFloat32();
    }
    return m;
  }
}
