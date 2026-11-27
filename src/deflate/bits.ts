// A little-endian bit writer as DEFLATE packs its stream: bits fill each byte from the least significant end.

export class BitWriter {
  buf: Uint8Array;
  pos = 0;
  private acc = 0;
  private count = 0;

  constructor(capacity = 1 << 16) {
    this.buf = new Uint8Array(capacity);
  }

  private grow(): void {
    const next = new Uint8Array(this.buf.length * 2);
    next.set(this.buf);
    this.buf = next;
  }

  /** Writes the low `n` bits of `value` (n <= 24), least significant first. */
  write(value: number, n: number): void {
    this.acc |= value << this.count;
    this.count += n;
    while (this.count >= 8) {
      if (this.pos === this.buf.length) this.grow();
      this.buf[this.pos++] = this.acc & 0xff;
      this.acc >>>= 8;
      this.count -= 8;
    }
  }

  /** Writes a Huffman code given most significant bit first (as canonical codes are defined). */
  writeCode(code: number, length: number): void {
    let reversed = 0;
    for (let i = 0; i < length; i++) {
      reversed = (reversed << 1) | (code & 1);
      code >>>= 1;
    }
    this.write(reversed, length);
  }

  /** Pads to a byte boundary with zero bits. */
  align(): void {
    if (this.count > 0) this.write(0, 8 - this.count);
  }

  writeByte(b: number): void {
    this.write(b & 0xff, 8);
  }

  /** Bits written so far. */
  get bitLength(): number {
    return this.pos * 8 + this.count;
  }

  bytes(): Uint8Array {
    this.align();
    return this.buf.slice(0, this.pos);
  }
}
