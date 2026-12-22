/**
 * Node's `Buffer` as a global. The Stellar SDK brings its own copy, but code written for
 * Node first (the contracts SDK among it) reaches for the global, which browsers lack.
 * This module must be the first import of the app.
 */
import { Buffer } from 'buffer';

const scope = globalThis as { Buffer?: typeof Buffer };
scope.Buffer ??= Buffer;
