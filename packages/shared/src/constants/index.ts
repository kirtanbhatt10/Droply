export * from './limits.js';
export * from './events.js';
export * from './errors.js';

/** Version of the DataChannel transfer protocol. Bumped on incompatible changes. */
export const PROTOCOL_VERSION = 1;

/** Alphabet for human-typed pairing codes: no 0/O, 1/I/L, or U to avoid confusion. */
export const PAIRING_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
/** 8 symbols × log2(30) ≈ 39 bits, combined with rate limiting and short TTLs. */
export const PAIRING_CODE_LENGTH = 8;
