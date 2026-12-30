// Codes a person types to replace a forgotten password. No imports from Postern, so the reset command can use it while the app runs.
import crypto from 'node:crypto';
const ABC = '23456789ABCDEFGHJKMNPQRSTVWXYZ';   // no 0/O, 1/I/L or U: easy to read out and to type
/** A random code of `groups` groups of four, for example 7KQ2-M9XD-R4TB. */
export const makeCode = (groups) => Array.from({ length: groups }, () => Array.from({ length: 4 }, () => ABC[crypto.randomInt(ABC.length)]).join('')).join('-');
/** Spaces, dashes and small letters do not matter. The code is long and random, so a plain hash is enough. */
export const codeHash = (code) => crypto.createHash('sha256').update('postern-code:' + String(code).toUpperCase().replace(/[^0-9A-Z]/g, '')).digest();
