import {
	Network,
	Wormhole,
	wormhole,
} from '@wormhole-foundation/sdk';
import evm from '@wormhole-foundation/sdk/evm';
import solana from '@wormhole-foundation/sdk/solana';
import sui from '@wormhole-foundation/sdk/sui';
import aptos from '@wormhole-foundation/sdk/aptos';

const NETWORK: Network = 'Testnet';

const modules: Array<() => Promise<any>> = [evm, solana, sui, aptos];

let cachedClient: Promise<Wormhole<'Testnet'>> | undefined;

export type WormholeClient = Wormhole<'Testnet'>;

export async function getWormholeClient(): Promise<WormholeClient> {
	if (!cachedClient) {
		cachedClient = wormhole<'Testnet'>(NETWORK, modules, {
			chains: {
				Solana: {
					rpc: 'https://api.devnet.solana.com',
				},
			},
		});
	}

	return cachedClient;
}

export function getNetwork(): Network {
	return NETWORK;
}
