import { config } from '../config';
import { createMockClient } from './mock';
import { createRealClient } from './real';
import type { ChainClient } from './types';

/**
 * The one place that decides where the data comes from.
 * VITE_CHAIN=testnet uses the deployed contracts; anything else uses the simulation.
 */
export const chain: ChainClient = config.chainMode === 'testnet' ? createRealClient() : createMockClient();

export * from './types';
