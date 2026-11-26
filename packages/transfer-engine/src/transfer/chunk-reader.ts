/**
 * Reads a Blob/File sequentially in fixed-size chunks.
 *
 * Data is fetched in read-ahead blocks of a few chunks (`blob.slice()` +
 * `arrayBuffer()`), so memory use is bounded by one block regardless of the
 * file size — a 20 GB video never has to fit in RAM.
 */
export class ChunkReader {
  private position: number;
  private block: Uint8Array | null = null;
  private blockStart = 0;
  private readonly blockBytes: number;

  constructor(
    private readonly blob: Blob,
    private readonly chunkSize: number,
    startOffset = 0,
    chunksPerBlock = 16,
  ) {
    if (chunkSize <= 0) throw new RangeError('chunkSize must be positive');
    if (startOffset < 0 || startOffset > blob.size)
      throw new RangeError('startOffset out of range');
    this.position = startOffset;
    this.blockBytes = chunkSize * chunksPerBlock;
  }

  get offset(): number {
    return this.position;
  }

  get done(): boolean {
    return this.position >= this.blob.size;
  }

  /** Returns the next chunk, or `null` at end of file. */
  async next(): Promise<Uint8Array | null> {
    if (this.done) return null;
    const end = Math.min(this.position + this.chunkSize, this.blob.size);

    if (
      !this.block ||
      this.position < this.blockStart ||
      end > this.blockStart + this.block.byteLength
    ) {
      this.blockStart = this.position;
      const blockEnd = Math.min(this.position + this.blockBytes, this.blob.size);
      this.block = new Uint8Array(await this.blob.slice(this.blockStart, blockEnd).arrayBuffer());
    }

    const chunk = this.block.subarray(this.position - this.blockStart, end - this.blockStart);
    this.position = end;
    return chunk;
  }
}
