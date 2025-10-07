import { Chain } from '@wormhole-foundation/sdk';

export interface RewardProgramConfig {
	sourceChain: Chain;
	destinationChain: Chain;
	tokenAddress: string;
	tokenSymbol: string;
	tokenDecimals: number;
	rewardApy: number;
	minimumStake: number;
	minimumClaimable: number;
}

export const rewardProgramConfig: RewardProgramConfig = {
	sourceChain: 'Solana',
	destinationChain: 'Berachain',
	tokenAddress: 'native',
	tokenSymbol: 'SOL',
	tokenDecimals: 9,
	rewardApy: 1200,
	minimumStake: 0.01,
	minimumClaimable: 0.0001,
};

export const supportedDestinations: Array<{ label: string; chain: Chain }> = [
	{ label: 'Berachain', chain: 'Berachain' },
	{ label: 'Polygon', chain: 'Polygon' },
	{ label: 'Avalanche C-Chain', chain: 'Avalanche' },
	{ label: 'Arbitrum Sepolia', chain: 'ArbitrumSepolia' },
	{ label: 'Base Sepolia', chain: 'BaseSepolia' },
	{ label: 'Optimism Sepolia', chain: 'OptimismSepolia' },
];
