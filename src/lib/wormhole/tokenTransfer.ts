import {
	Chain,
	ChainAddress,
	Network,
	TokenId,
	TokenTransfer,
	Wormhole,
} from '@wormhole-foundation/sdk';
import { SignerStuff } from '../../helpers/helpers';

export interface TransferDeliveryOptions {
	protocol: TokenTransfer.Protocol;
	nativeGas?: bigint;
}

export interface TransferRoute<N extends Network> {
	token: TokenId;
	amount: bigint;
	source: SignerStuff<N, Chain>;
	destination: SignerStuff<N, Chain>;
	recipient?: ChainAddress<Chain>;
	delivery?: TransferDeliveryOptions;
	payload?: Uint8Array;
	attestationTimeoutMs?: number;
}

type TransferQuoteResult<N extends Network> = Awaited<ReturnType<typeof TokenTransfer.quoteTransfer<N>>>;

export interface TransferResult<N extends Network> {
	xfer: TokenTransfer<N>;
	quote: TransferQuoteResult<N>;
	sourceTransactions: string[];
	destinationTransactions: string[];
	executorStatus?: unknown;
	logs: string[];
	wormholeTxId?: string;
	wormholeScanUrl?: string;
}

export type TransferProgressStep = 'quote' | 'sourceTx' | 'attestation' | 'destination' | 'complete';

export interface TransferProgressEvent {
	step: TransferProgressStep;
	status: 'active' | 'completed';
	detail?: string;
	data?: Record<string, unknown>;
}

export interface TransferExecutionOptions {
	onProgress?: (event: TransferProgressEvent) => void;
}

export async function executeTokenTransfer<N extends Network>(
	wh: Wormhole<N>,
	network: Network,
	route: TransferRoute<N>,
	options: TransferExecutionOptions = {}
): Promise<TransferResult<N>> {
	const protocol = route.delivery?.protocol ?? 'TokenBridge';
	let xfer: TokenTransfer<N>;
	const logs: string[] = [];
	const onProgress = options.onProgress;

	const recipient = route.recipient ?? route.destination.address;

	if (protocol === 'TokenBridge') {
		xfer = await wh.tokenTransfer(
			route.token,
			route.amount,
			route.source.address,
			recipient,
			protocol,
			route.payload
		);
	} else if (protocol === 'AutomaticTokenBridge') {
		xfer = await wh.tokenTransfer(
			route.token,
			route.amount,
			route.source.address,
			recipient,
			protocol,
			route.delivery?.nativeGas
		);
	} else if (protocol === 'ExecutorTokenBridge') {
		xfer = await wh.tokenTransfer(
			route.token,
			route.amount,
			route.source.address,
			recipient,
			protocol
		);
	} else {
		throw new Error(`Unsupported protocol: ${protocol}`);
	}

	logs.push(
		`Preparing transfer of ${route.amount.toString()} units from ${route.source.chain.chain} to ${route.destination.chain.chain} via ${protocol}.`
	);

	let quote: TransferQuoteResult<N>;
	onProgress?.({
		step: 'quote',
		status: 'active',
		detail: 'Requesting bridge quote…',
	});
	if (xfer.transfer.protocol === 'ExecutorTokenBridge') {
		const dstTb = await route.destination.chain.getExecutorTokenBridge();
		const dstToken = await TokenTransfer.lookupDestinationToken(
			route.source.chain,
			route.destination.chain,
			route.token
		);
		const { msgValue, gasLimit } = await dstTb.estimateMsgValueAndGasLimit(dstToken);
		quote = await TokenTransfer.quoteTransfer(wh, route.source.chain, route.destination.chain, {
			...xfer.transfer,
			msgValue,
			gasLimit,
		});
		xfer.transfer.executorQuote = quote.details.executorQuote;
	} else {
		quote = await TokenTransfer.quoteTransfer(
			wh,
			route.source.chain,
			route.destination.chain,
			xfer.transfer
		);
	}
	logs.push(
		`Quote ready. Destination amount: ${quote.destinationToken.amount.toString()} (token ${quote.destinationToken.token.chain}).`
	);
	onProgress?.({
		step: 'quote',
		status: 'completed',
		detail: `Destination amount ${quote.destinationToken.amount.toString()} ${quote.destinationToken.token.chain}.`,
	});

	const insufficientReward =
		typeof quote.destinationToken.amount === 'bigint'
			? quote.destinationToken.amount < 0n
			: quote.destinationToken.amount < 0;

	if (xfer.transfer.protocol === 'AutomaticTokenBridge' && insufficientReward)
		throw new Error(
			'The amount requested is too low to cover the fee and any native gas requested.'
		);

	onProgress?.({
		step: 'sourceTx',
		status: 'active',
		detail: `Submitting source transaction on ${route.source.chain.chain}…`,
	});
	const sourceTransactions = await xfer.initiateTransfer(route.source.signer);
	logs.push(`Source transaction submitted: ${sourceTransactions[0]}`);
	const wormholeTxId = sourceTransactions[1] ?? sourceTransactions[0];
	if (wormholeTxId) {
		logs.push(`Wormhole transaction id: ${wormholeTxId}`);
	}
	onProgress?.({
		step: 'sourceTx',
		status: 'completed',
		detail: `Source transaction ${sourceTransactions[0]}`,
		data: {
			sourceTx: sourceTransactions[0],
			wormholeTxId,
		},
	});

	let executorStatus: unknown;
	if (route.delivery?.protocol === 'ExecutorTokenBridge') {
		let retry = 0;
		while (retry < 5) {
			try {
				const [status] = await wh.getExecutorTxStatus(
					sourceTransactions.at(-1)!,
					xfer.fromChain.chain
				);
				if (status) {
					executorStatus = status;
					break;
				}
			} catch (error) {
				console.error('Error fetching executor transfer status: ', error);
			}
			await new Promise((resolve) => setTimeout(resolve, 5000));
			retry++;
		}
	}

	const shouldCompleteManually = protocol === 'TokenBridge';
	const destinationTransactions: string[] = [];

	if (shouldCompleteManually) {
		const attestationTimeout = route.attestationTimeoutMs ?? 30 * 60 * 1000;
		logs.push('Waiting for guardian attestation…');
		onProgress?.({
			step: 'attestation',
			status: 'active',
			detail: 'Waiting for guardian attestation…',
		});
		await xfer.fetchAttestation(attestationTimeout);
		onProgress?.({
			step: 'attestation',
			status: 'completed',
			detail: 'Guardian attestation received.',
		});
		logs.push('Completing transfer on destination chain…');
		onProgress?.({
			step: 'destination',
			status: 'active',
			detail: `Completing transfer on ${route.destination.chain.chain}…`,
		});
		const destTxids = await xfer.completeTransfer(route.destination.signer);
		destinationTransactions.push(...destTxids);
		if (destTxids.length) logs.push(`Destination transaction: ${destTxids[0]}`);
		const destinationDetail =
			destTxids.length > 0
				? `Destination transaction ${destTxids[0]}`
				: `Destination transfer submitted on ${route.destination.chain.chain}`;
		onProgress?.({
			step: 'destination',
			status: 'completed',
			detail: destinationDetail,
			data: {
				destinationTx: destTxids[0],
			},
		});
	}

	if (destinationTransactions.length) {
		logs.push('Transfer completed successfully.');
		onProgress?.({
			step: 'complete',
			status: 'completed',
			detail: 'Transfer completed successfully.',
			data: {
				wormholeTxId,
			},
		});
	} else {
		logs.push('Transfer submitted. Awaiting automatic settlement.');
		onProgress?.({
			step: 'attestation',
			status: 'active',
			detail: 'Guardian attestation handled automatically.',
		});
		onProgress?.({
			step: 'attestation',
			status: 'completed',
			detail: 'Guardian attestation handled automatically.',
		});
		onProgress?.({
			step: 'destination',
			status: 'active',
			detail: 'Destination settlement handled by protocol.',
		});
		onProgress?.({
			step: 'destination',
			status: 'completed',
			detail: 'Destination settlement handled by protocol.',
		});
		onProgress?.({
			step: 'complete',
			status: 'completed',
			detail: 'Transfer submitted. Awaiting automatic settlement.',
			data: {
				wormholeTxId,
			},
		});
	}

	return {
		xfer,
		quote,
		sourceTransactions,
		destinationTransactions,
		executorStatus,
		logs,
		wormholeTxId,
		wormholeScanUrl: wormholeTxId
			? `https://wormholescan.io/#/tx/${wormholeTxId}?network=${network}`
			: undefined,
	};
}
