import { Chain, TokenTransfer, Wormhole, amount } from '@wormhole-foundation/sdk';
import { getSigner, getTokenDecimals } from '../../helpers/helpers';
import { getWormholeClient, getNetwork } from '../wormhole/client';
import { executeTokenTransfer, TransferExecutionOptions } from '../wormhole/tokenTransfer';

export interface RewardBridgeRequest {
	sourceChain: Chain;
	destinationChain: Chain;
	tokenAddress: string;
	amount: string;
	recipientAddress?: string;
	protocol?: TokenTransfer.Protocol;
	nativeGas?: string;
	attestationTimeoutMs?: number;
	payload?: Uint8Array;
	sourceGasLimit?: bigint;
	destinationGasLimit?: bigint;
}

interface RewardBridgeOptions {
	onProgress?: TransferExecutionOptions['onProgress'];
}

export async function bridgeReward(req: RewardBridgeRequest, options: RewardBridgeOptions = {}) {
	const wh = await getWormholeClient();
	const sourceChain = wh.getChain(req.sourceChain);
	const destinationChain = wh.getChain(req.destinationChain);

	const tokenId = Wormhole.tokenId(sourceChain.chain, req.tokenAddress);
	const decimals = await getTokenDecimals(wh, tokenId, sourceChain);

	const transferAmount = amount.units(amount.parse(req.amount, decimals));
	const nativeGas = req.nativeGas ? amount.units(amount.parse(req.nativeGas, decimals)) : undefined;

	const source = await getSigner(sourceChain, req.sourceGasLimit);
	const destination = await getSigner(destinationChain, req.destinationGasLimit);

	const sourceTokenBalance = await sourceChain.getBalance(source.signer.address(), tokenId.address);

	if (sourceTokenBalance === undefined || sourceTokenBalance === null)
		throw new Error('Failed to get source token balance for reward transfer');

	if (sourceTokenBalance < transferAmount)
		throw new Error('Insufficient balance to distribute rewards via the bridge');

	return executeTokenTransfer(
		wh,
		getNetwork(),
		{
			token: tokenId,
			amount: transferAmount,
			source,
			destination,
			recipient: destination.address,
			delivery: {
				protocol: req.protocol ?? 'TokenBridge',
				nativeGas,
			},
			payload: req.payload,
			attestationTimeoutMs: req.attestationTimeoutMs,
		},
		{
			onProgress: options.onProgress,
		}
	);
}
