import { NextResponse } from 'next/server';
import { z } from 'zod';
import { rewardProgramConfig, supportedDestinations } from '@/config/rewards';
import { commitClaim, previewClaim } from '@/lib/rewards/stakingStore';
import { bridgeReward } from '@/lib/rewards/rewardBridge';
import {
	completeClaimProgress,
	failClaimProgress,
	markClaimStep,
	setClaimWormholeScanUrl,
	startClaimProgress,
} from '@/lib/rewards/claimProgressStore';
import type { TransferProgressEvent } from '@/lib/wormhole/tokenTransfer';
import { getBridgeMode } from '@/lib/rewards/bridgeMode';

export const runtime = 'nodejs';

const claimSchema = z.object({
	address: z.string().min(3, 'Address is required.'),
	destinationChain: z.string().min(2, 'Destination chain is required.'),
	recipientAddress: z.string().min(3, 'Recipient address is required.'),
});

export async function POST(request: Request) {
	const body = await request.json().catch(() => null);
	if (!body) {
		return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
	}

	const parsed = claimSchema.safeParse(body);
	if (!parsed.success) {
		const message = parsed.error.issues.map((issue) => issue.message).join(', ');
		return NextResponse.json({ error: message }, { status: 400 });
	}

	const destination = supportedDestinations.find(
		(entry) => entry.chain === parsed.data.destinationChain
	);
	if (!destination) {
		return NextResponse.json({ error: 'Unsupported destination chain.' }, { status: 400 });
	}

	const claim = previewClaim(parsed.data.address, rewardProgramConfig.rewardApy);
	if (!claim) {
		return NextResponse.json({ error: 'Nothing to claim for that address.' }, { status: 404 });
	}

	if (claim.reward < rewardProgramConfig.minimumClaimable) {
		return NextResponse.json(
			{
				error: `Accrued rewards must exceed ${rewardProgramConfig.minimumClaimable} ${rewardProgramConfig.tokenSymbol} before bridging.`,
			},
			{ status: 400 }
		);
	}

	const mode = getBridgeMode();
	const normalizedAddress = parsed.data.address.trim();
	const normalizedRecipient = parsed.data.recipientAddress.trim();

	startClaimProgress(
		normalizedAddress,
		destination.chain,
		normalizedRecipient,
		claim.reward,
		mode.mode
	);
	markClaimStep(normalizedAddress, 'start', 'completed', 'Reward claim accepted.');

	if (mode.mode === 'simulated') {
		const position = commitClaim(normalizedAddress, claim.reward, rewardProgramConfig.rewardApy);
		if (!position) {
			failClaimProgress(normalizedAddress, 'Unable to persist simulated reward claim.');
			return NextResponse.json(
				{ error: 'Unable to persist simulated reward claim.' },
				{ status: 500 }
			);
		}
		markClaimStep(
			normalizedAddress,
			'quote',
			'completed',
			'Simulation mode enabled; bridge quote not requested.'
		);
		markClaimStep(
			normalizedAddress,
			'sourceTx',
			'completed',
			'Simulation mode enabled; no source transaction executed.'
		);
		markClaimStep(
			normalizedAddress,
			'attestation',
			'completed',
			'Simulation mode enabled; guardian attestation skipped.'
		);
		markClaimStep(
			normalizedAddress,
			'destination',
			'completed',
			'Simulation mode enabled; destination transaction skipped.'
		);
		completeClaimProgress(
			normalizedAddress,
			'Rewards recorded locally (simulation mode).',
			undefined
		);

		return NextResponse.json({
			reward: claim.reward,
			position,
			bridge: {
				mode: mode.mode,
				reason: `Missing environment variables: ${mode.missing.join(', ')}`,
				destinationChain: destination.chain,
				recipient: normalizedRecipient,
				sourceTransactions: [`simulated-${Date.now().toString(16)}`],
				destinationTransactions: [],
				logs: ['Simulation mode enabled; no on-chain transfer was executed.'],
			},
		});
	}

	const rewardAsString = claim.reward.toFixed(rewardProgramConfig.tokenDecimals);

	try {
		const handleProgress = (event: TransferProgressEvent) => {
			const detail = typeof event.detail === 'string' ? event.detail : undefined;
			switch (event.step) {
				case 'quote':
					markClaimStep(normalizedAddress, 'quote', event.status, detail);
					break;
				case 'sourceTx':
					markClaimStep(normalizedAddress, 'sourceTx', event.status, detail);
					break;
				case 'attestation':
					markClaimStep(normalizedAddress, 'attestation', event.status, detail);
					break;
				case 'destination':
					markClaimStep(normalizedAddress, 'destination', event.status, detail);
					break;
				case 'complete':
					markClaimStep(normalizedAddress, 'complete', event.status, detail);
					break;
				default:
					break;
			}
		};

		const bridgeResult = await bridgeReward(
			{
				sourceChain: rewardProgramConfig.sourceChain,
				destinationChain: destination.chain,
				tokenAddress: rewardProgramConfig.tokenAddress,
				amount: rewardAsString,
				recipientAddress: normalizedRecipient,
				protocol: 'TokenBridge',
			},
			{ onProgress: handleProgress }
		);

		console.log('Bridge result:', bridgeResult);

		const position = commitClaim(normalizedAddress, claim.reward, rewardProgramConfig.rewardApy);
		if (!position) {
			failClaimProgress(
				normalizedAddress,
				'Reward claim bridged but state persistence failed.'
			);
			return NextResponse.json(
				{ error: 'Reward claim bridged but state persistence failed.' },
				{ status: 500 }
			);
		}

		setClaimWormholeScanUrl(normalizedAddress, bridgeResult.wormholeScanUrl);
		const completionDetail = bridgeResult.destinationTransactions.length
			? 'Rewards transferred successfully.'
			: 'Transfer submitted. Awaiting automatic settlement.';
		completeClaimProgress(
			normalizedAddress,
			completionDetail,
			bridgeResult.wormholeScanUrl
		);

		return NextResponse.json({
			reward: claim.reward,
			position,
			bridge: {
				mode: mode.mode,
				destinationChain: destination.chain,
				recipient: normalizedRecipient,
				sourceTransactions: bridgeResult.sourceTransactions,
				destinationTransactions: bridgeResult.destinationTransactions,
				logs: bridgeResult.logs,
				wormholeTxId: bridgeResult.wormholeTxId,
				wormholeScanUrl: bridgeResult.wormholeScanUrl,
			},
		});
	} catch (error) {
		console.error('Reward bridge failed', error);
		const message =
			error instanceof Error
				? error.message
				: 'Unexpected error while bridging rewards. Check RPC availability and key configuration.';

		const status = message.startsWith('Invalid recipient address') ? 400 : 500;
		failClaimProgress(normalizedAddress, message);

		return NextResponse.json({ error: message }, { status });
	}
}
