'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import { PublicKey } from '@solana/web3.js';
import { rewardProgramConfig, supportedDestinations } from '@/config/rewards';

interface StakePosition {
	address: string;
	staked: number;
	accruedRewards: number;
	totalClaimed: number;
	lastAccrued: number;
	lastClaimed: number | null;
}

interface PositionsResponse {
	positions: StakePosition[];
	summary: {
		totalStaked: number;
		totalAccrued: number;
	};
}

interface ClaimSummary {
	reward: number;
	txSummary?: {
		sourceTransactions: string[];
		destinationTransactions: string[];
	};
	mode?: 'live' | 'simulated';
	reason?: string;
	destinationChain?: string;
	recipient?: string;
	logs?: string[];
	wormholeTxId?: string;
	wormholeScanUrl?: string;
}

type Feedback = {
	type: 'success' | 'error';
	message: string;
	details?: string;
};

type ClaimStepStatus = 'pending' | 'active' | 'completed' | 'error';

interface ClaimProgressStep {
	key: 'start' | 'quote' | 'sourceTx' | 'attestation' | 'destination' | 'complete';
	label: string;
	status: ClaimStepStatus;
	detail?: string;
	timestamp?: number;
}

interface ClaimProgress {
	address: string;
	destinationChain: string;
	recipient: string;
	reward?: number;
	mode?: 'live' | 'simulated';
	wormholeScanUrl?: string;
	startedAt: number;
	updatedAt: number;
	steps: ClaimProgressStep[];
	error?: string;
}

const fetcher = async (url: string) => {
	const res = await fetch(url, { cache: 'no-store' });
	if (!res.ok) {
		throw new Error(`Request failed with status ${res.status}`);
	}
	return res.json() as Promise<PositionsResponse>;
};

const BASE_PROGRESS_STEPS: ClaimProgressStep[] = [
	{ key: 'start', label: 'Initiating reward claim', status: 'pending' },
	{ key: 'quote', label: 'Estimating bridge quote', status: 'pending' },
	{ key: 'sourceTx', label: 'Source transaction created', status: 'pending' },
	{ key: 'attestation', label: 'Awaiting guardian attestation', status: 'pending' },
	{ key: 'destination', label: 'Processing destination transaction', status: 'pending' },
	{ key: 'complete', label: 'Transfer completed', status: 'pending' },
];

function createInitialProgress(address: string, destinationChain: string, recipient: string): ClaimProgress {
	const now = Date.now();
	return {
		address,
		destinationChain,
		recipient,
		startedAt: now,
		updatedAt: now,
		steps: BASE_PROGRESS_STEPS.map<ClaimProgressStep>((step) => ({
			...step,
			status: step.key === 'start' ? 'active' : 'pending',
			timestamp: step.key === 'start' ? now : undefined,
		})),
	};
}

export function RewardDashboard() {
	const { data, error, mutate, isValidating } = useSWR('/api/rewards/positions', fetcher, {
		refreshInterval: 15_000,
	});

	const [stakeAddress, setStakeAddress] = useState('');
	const [stakeAmount, setStakeAmount] = useState('');
	const [ackSimulation, setAckSimulation] = useState(false);
	const [isStaking, setIsStaking] = useState(false);

	const [claimAddress, setClaimAddress] = useState('');
	const [destinationChain, setDestinationChain] = useState(rewardProgramConfig.destinationChain);
	const [recipientAddress, setRecipientAddress] = useState('');
	const [isClaiming, setIsClaiming] = useState(false);
	const [claimSummary, setClaimSummary] = useState<ClaimSummary | null>(null);
	const [claimProgress, setClaimProgress] = useState<ClaimProgress | null>(null);
	const [isClaimDetailsOpen, setIsClaimDetailsOpen] = useState(true);

	const [feedback, setFeedback] = useState<Feedback | null>(null);
	const progressPollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

	const stopProgressPolling = useCallback(() => {
		if (progressPollingRef.current) {
			clearInterval(progressPollingRef.current);
			progressPollingRef.current = null;
		}
	}, []);

	const fetchClaimProgress = useCallback(
		async (address: string) => {
			try {
				const response = await fetch(
					`/api/rewards/claim/progress?address=${encodeURIComponent(address)}`,
					{ cache: 'no-store' }
				);
				if (!response.ok) {
					return null;
				}
				const payload = (await response.json()) as { progress: ClaimProgress | null };
				if (payload.progress) {
					setClaimProgress(payload.progress);
					const completeStep = payload.progress.steps.find((step) => step.key === 'complete');
					const finished =
						payload.progress.error ||
						completeStep?.status === 'completed' ||
						completeStep?.status === 'error';
					if (finished) {
						stopProgressPolling();
					}
					return payload.progress;
				}
			} catch (error) {
				console.warn('Unable to refresh claim progress', error);
			}
			return null;
		},
		[stopProgressPolling]
	);

	const startProgressPolling = useCallback(
		(address: string) => {
			stopProgressPolling();
			setTimeout(() => {
				void fetchClaimProgress(address);
			}, 150);
			progressPollingRef.current = setInterval(() => {
				void fetchClaimProgress(address);
			}, 5000);
		},
		[fetchClaimProgress, stopProgressPolling]
	);

	useEffect(() => {
		return () => {
			stopProgressPolling();
		};
	}, [stopProgressPolling]);

	const summary = useMemo(() => {
		if (!data) {
			return { totalStaked: 0, totalAccrued: 0 };
		}
		return data.summary;
	}, [data]);

	const positions = data?.positions ?? [];
	const isLoading = !data && !error;
	const progressSteps = claimProgress?.steps ?? BASE_PROGRESS_STEPS;
	const completedSteps = progressSteps.filter((step) => step.status === 'completed').length;
	const progressPercent =
		progressSteps.length > 0 ? Math.round((completedSteps / progressSteps.length) * 100) : 0;
	const hasProgressContext = Boolean(isClaiming || claimProgress);
	const progressHasError =
		Boolean(claimProgress?.error) || progressSteps.some((step) => step.status === 'error');
	const resolvedMode = claimSummary?.mode ?? claimProgress?.mode;
	const isSimulationMode = resolvedMode === 'simulated';
	const progressStatusLabel = progressHasError
		? 'Failed'
		: isClaiming
			? 'In progress'
			: completedSteps === progressSteps.length && claimProgress
				? isSimulationMode
					? 'Simulated'
					: 'Completed'
				: claimProgress
					? 'Awaiting updates'
					: 'Idle';
	const progressAccentClass = progressHasError
		? 'progress-error'
		: progressStatusLabel === 'Completed'
			? 'progress-complete'
			: 'progress-active';
	const progressBarWidth = Math.min(
		progressPercent === 0 && hasProgressContext ? 6 : progressPercent,
		100
	);
	const displayRewardAmount = claimSummary?.reward ?? claimProgress?.reward ?? null;
	const displayDestination =
		claimSummary?.destinationChain ?? claimProgress?.destinationChain ?? destinationChain;
	const displayRecipient = claimSummary?.recipient ?? claimProgress?.recipient ?? null;
	const wormholeScanUrl = claimSummary?.wormholeScanUrl ?? claimProgress?.wormholeScanUrl;

	const handleStake = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setFeedback(null);

		if (!ackSimulation) {
			setFeedback({
				type: 'error',
				message: 'Please acknowledge the simulation notice before staking.',
			});
			return;
		}

		if (!stakeAddress.trim()) {
			setFeedback({ type: 'error', message: 'Enter a Solana wallet address before staking.' });
			return;
		}

		let normalizedStakeAddress: string;
		try {
			normalizedStakeAddress = new PublicKey(stakeAddress.trim()).toBase58();
		} catch (error) {
			setFeedback({
				type: 'error',
				message: 'Stake with a valid Solana base58 address (e.g. Phantom wallet).',
			});
			return;
		}

		const amount = Number(stakeAmount);
		if (!Number.isFinite(amount) || amount <= 0) {
			setFeedback({ type: 'error', message: 'Stake amount must be greater than zero.' });
			return;
		}
		if (amount < rewardProgramConfig.minimumStake) {
			setFeedback({
				type: 'error',
				message: `Minimum stake is ${rewardProgramConfig.minimumStake} ${rewardProgramConfig.tokenSymbol}.`,
			});
			return;
		}

		setIsStaking(true);
		try {
			const response = await fetch('/api/rewards/stake', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
				},
				body: JSON.stringify({ address: normalizedStakeAddress, amount }),
			});

			if (!response.ok) {
				const payload = await response.json().catch(() => ({}));
				throw new Error(payload.error ?? 'Unable to stake at the moment.');
			}

			await mutate();
			setStakeAmount('');
			setFeedback({
				type: 'success',
				message: 'Stake recorded. Rewards are now accruing cross-chain.',
			});
		} catch (err) {
			setFeedback({
				type: 'error',
				message: err instanceof Error ? err.message : 'Stake transaction failed. Please retry.',
			});
		} finally {
			setIsStaking(false);
		}
	};

	const handleClaim = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setFeedback(null);
		setClaimSummary(null);
		setClaimProgress(null);
		stopProgressPolling();

		if (!claimAddress.trim()) {
			setFeedback({ type: 'error', message: 'Enter the wallet that accrued rewards.' });
			return;
		}

		let normalizedClaimAddress: string;
		try {
			normalizedClaimAddress = new PublicKey(claimAddress.trim()).toBase58();
		} catch (error) {
			setFeedback({ type: 'error', message: 'Provide a valid Solana address for the staker wallet.' });
			return;
		}

		const trimmedRecipient = recipientAddress.trim();
		if (!trimmedRecipient) {
			setFeedback({ type: 'error', message: 'Enter the recipient wallet on the destination chain.' });
			return;
		}

		if (!/^0x[a-fA-F0-9]{40}$/.test(trimmedRecipient)) {
			setFeedback({
				type: 'error',
				message: 'Recipient must be a valid EVM-compatible address (0x-prefixed).',
			});
			return;
		}

		setClaimProgress(createInitialProgress(normalizedClaimAddress, destinationChain, trimmedRecipient));
		startProgressPolling(normalizedClaimAddress);
		setIsClaimDetailsOpen(true);

		setIsClaiming(true);
		try {
			const response = await fetch('/api/rewards/claim', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
				},
				body: JSON.stringify({
					address: normalizedClaimAddress,
					destinationChain,
					recipientAddress: trimmedRecipient,
				}),
			});

			const payload = await response.json().catch(() => ({}));
			if (!response.ok) {
				throw new Error(payload.error ?? 'Reward claim failed.');
			}

			await mutate();
			setClaimSummary({
				reward: payload.reward,
				mode: payload.bridge?.mode,
				reason: payload.bridge?.reason,
				destinationChain: payload.bridge?.destinationChain,
				recipient: payload.bridge?.recipient ?? trimmedRecipient,
				logs: payload.bridge?.logs ?? [],
				wormholeTxId: payload.bridge?.wormholeTxId,
				wormholeScanUrl: payload.bridge?.wormholeScanUrl,
				txSummary: payload.bridge
					? {
							sourceTransactions: payload.bridge.sourceTransactions ?? [],
							destinationTransactions: payload.bridge.destinationTransactions ?? [],
					  }
					: undefined,
			});
			setClaimAddress('');
			setRecipientAddress('');

			const successMessage =
				payload.bridge?.mode === 'simulated'
					? 'Rewards recorded in simulation mode. Configure keys for live transfers.'
					: 'Rewards dispatched through Wormhole.';
			setFeedback({
				type: 'success',
				message: successMessage,
				details: payload.bridge?.reason,
			});
		} catch (err) {
			setFeedback({
				type: 'error',
				message: err instanceof Error ? err.message : 'Unable to bridge rewards right now.',
			});
		} finally {
			await fetchClaimProgress(normalizedClaimAddress);
			setIsClaiming(false);
			stopProgressPolling();
		}
	};

	return (
		<div className="container">
			<span className="pill">Reward Program • Wormhole Token Bridge</span>
			<h1 className="heading">Cross-chain staking rewards</h1>
			<p className="subheading">
				Stake tokens on {rewardProgramConfig.sourceChain} and deliver yield to recipients on the supported destination
				chains via the Wormhole Token Bridge. This demo keeps a local ledger but performs real transfers when configured
				with private keys.
			</p>
			<div className="notice">
				<strong>Heads up:</strong> staking updates a demo ledger only. Claiming rewards draws SOL from the configured
				treasury wallets and bridges it to the recipient you specify. Use Solana addresses for staking and 0x-prefixed EVM
				addresses for rewards.
			</div>

			<div className="grid grid-two">
				<section className="card">
					<h2>Stake tokens</h2>
					<p style={{ color: 'rgba(226,232,240,0.75)', marginBottom: '1rem' }}>
						APY {Math.round(rewardProgramConfig.rewardApy * 100)}% · Source chain {rewardProgramConfig.sourceChain}
					</p>
					<form onSubmit={handleStake} className="grid" style={{ gap: '1rem' }}>
						<label className="label" htmlFor="stake-address">
							Staker wallet (Solana)
						</label>
						<input
							id="stake-address"
							className="input"
							placeholder="Example: 8fj4… (Solana base58)"
							value={stakeAddress}
							onChange={(event) => setStakeAddress(event.target.value)}
							required
						/>

						<label className="label" htmlFor="stake-amount">
							Stake amount ({rewardProgramConfig.tokenSymbol})
						</label>
						<input
							id="stake-amount"
							className="input"
							type="number"
							min={rewardProgramConfig.minimumStake}
							step="0.000000001"
							placeholder="0.00"
							value={stakeAmount}
							onChange={(event) => setStakeAmount(event.target.value)}
							required
						/>

						<label className="ack" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}>
							<input
								type="checkbox"
								checked={ackSimulation}
								onChange={(event) => setAckSimulation(event.target.checked)}
							/>
							I understand this staking action is simulated and does not lock SOL on-chain.
						</label>

						<button className="button" disabled={isStaking} type="submit">
							{isStaking ? 'Staking…' : 'Start earning rewards'}
						</button>
					</form>
				</section>

				<section className="card">
					<h2>Bridge rewards</h2>
					<p style={{ color: 'rgba(226,232,240,0.75)', marginBottom: '1rem' }}>
						Claim rewards and deliver {rewardProgramConfig.tokenSymbol} to a destination wallet.
					</p>
					<form onSubmit={handleClaim} className="grid" style={{ gap: '1rem' }}>
						<label className="label" htmlFor="claim-address">
							Staker wallet (Solana)
						</label>
						<input
							id="claim-address"
							className="input"
							placeholder="Solana wallet that accrued rewards"
							value={claimAddress}
							onChange={(event) => setClaimAddress(event.target.value)}
							required
						/>

						<label className="label" htmlFor="claim-destination">
							Destination chain
						</label>
						<select
							id="claim-destination"
							className="select"
							value={destinationChain}
							onChange={(event) => setDestinationChain(event.target.value as typeof destinationChain)}
						>
							{supportedDestinations.map((option) => (
								<option key={option.chain} value={option.chain}>
									{option.label}
								</option>
							))}
						</select>

						<label className="label" htmlFor="claim-recipient">
							Recipient wallet (EVM)
						</label>
						<input
							id="claim-recipient"
							className="input"
							placeholder="0x… destination wallet"
							value={recipientAddress}
							onChange={(event) => setRecipientAddress(event.target.value)}
							required
						/>

						<button className="button" disabled={isClaiming} type="submit">
							{isClaiming ? 'Dispatching rewards…' : 'Claim & bridge rewards'}
						</button>
					</form>

					{hasProgressContext && (
						<div className="card claim-status-card">
							<div className="claim-status-header">
								<h3>Reward transfer status</h3>
								<div className="claim-status-controls">
									<span className={`status-pill ${progressAccentClass}`}>{progressStatusLabel}</span>
									<button
										type="button"
										className="collapse-button"
										onClick={() => setIsClaimDetailsOpen((current) => !current)}
										aria-expanded={isClaimDetailsOpen}
										aria-label={isClaimDetailsOpen ? 'Hide transfer details' : 'Show transfer details'}
									>
										<span
											className={`collapse-icon ${isClaimDetailsOpen ? 'open' : 'collapsed'}`}
											aria-hidden="true"
										>
											{isClaimDetailsOpen ? '▴' : '▾'}
										</span>
									</button>
								</div>
							</div>

							{displayRewardAmount !== null && (
								<p className="claim-status-amount">
									{progressStatusLabel === 'Completed' ? 'Delivered' : 'Transferring'}{' '}
									{displayRewardAmount.toFixed(6)} {rewardProgramConfig.tokenSymbol} to{' '}
									{displayDestination}.
								</p>
							)}

							<div className="progress-bar">
								<div
									className={`progress-bar-fill ${progressAccentClass}`}
									style={{ width: `${progressBarWidth}%` }}
								/>
							</div>

							{isClaimDetailsOpen && (
								<>
									<ul className="timeline">
										{progressSteps.map((step) => (
											<li key={step.key} className={`timeline-item ${step.status}`}>
												<span className="timeline-marker" />
												<div>
													<strong>{step.label}</strong>
													{step.detail && (
														<div className="timeline-detail break-text">{step.detail}</div>
													)}
												</div>
											</li>
										))}
									</ul>

									{claimProgress?.error && (
										<div className="progress-error-message break-text">{claimProgress.error}</div>
									)}

									<div className="claim-status-meta">
										{displayRecipient && (
											<div>
												<span className="meta-label">Recipient</span>
												<p className="meta-value break-text">{displayRecipient}</p>
											</div>
										)}
										<div>
											<span className="meta-label">Destination</span>
											<p className="meta-value">{displayDestination}</p>
										</div>
										{wormholeScanUrl && (
											<div>
												<span className="meta-label">Explorer</span>
												<p className="meta-value">
													<a href={wormholeScanUrl} target="_blank" rel="noreferrer">
														View on WormholeScan
													</a>
												</p>
											</div>
										)}
									</div>

									{claimSummary?.reason && (
										<p className="claim-status-note break-text">{claimSummary.reason}</p>
									)}

									{claimSummary?.txSummary && (
										<div className="claim-status-transactions">
											{claimSummary.txSummary.sourceTransactions.length > 0 && (
												<div>
													<strong>Source txs</strong>
													<ul>
														{claimSummary.txSummary.sourceTransactions.map((tx) => (
															<li key={tx} className="break-text">
																{tx}
															</li>
														))}
													</ul>
												</div>
											)}
											{claimSummary.txSummary.destinationTransactions.length > 0 && (
												<div>
													<strong>Destination txs</strong>
													<ul>
														{claimSummary.txSummary.destinationTransactions.map((tx) => (
															<li key={tx} className="break-text">
																{tx}
															</li>
														))}
													</ul>
												</div>
											)}
										</div>
									)}
								</>
							)}

							{!isClaimDetailsOpen && claimProgress?.error && (
								<div className="progress-error-message break-text">{claimProgress.error}</div>
							)}

							{!isClaimDetailsOpen && claimSummary?.reason && (
								<p className="claim-status-note break-text">{claimSummary.reason}</p>
							)}

							{!isClaimDetailsOpen && wormholeScanUrl && (
								<p className="claim-status-quicklink">
									<a href={wormholeScanUrl} target="_blank" rel="noreferrer">
										View on WormholeScan
									</a>
								</p>
							)}
						</div>
					)}
				</section>
			</div>

			{feedback && (
				<div className={`feedback ${feedback.type}`}>
					<strong style={{ display: 'block', marginBottom: '0.25rem' }}>
						{feedback.type === 'success' ? 'Success' : 'Heads up'}
					</strong>
					<span>{feedback.message}</span>
					{feedback.details && <div style={{ marginTop: '0.25rem', opacity: 0.85 }}>{feedback.details}</div>}
				</div>
			)}

			<section className="card" style={{ marginTop: '2rem' }}>
				<header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
					<h2 style={{ margin: 0 }}>Program activity</h2>
					<span style={{ fontSize: '0.85rem', color: 'rgba(148,163,184,0.75)' }}>
						{isValidating ? 'Refreshing…' : 'Live data'} • {positions.length} staker{positions.length === 1 ? '' : 's'}
					</span>
				</header>

				<div style={{ display: 'flex', gap: '1.5rem', marginTop: '1.5rem', flexWrap: 'wrap' }}>
					<div style={{ flex: '1 1 200px' }}>
						<strong style={{ fontSize: '0.85rem', color: 'rgba(148,163,184,0.78)' }}>Total staked</strong>
						<p style={{ fontSize: '1.5rem', margin: '0.35rem 0 0', fontWeight: 600 }}>
							{summary.totalStaked.toFixed(2)} {rewardProgramConfig.tokenSymbol}
						</p>
					</div>
					<div style={{ flex: '1 1 200px' }}>
						<strong style={{ fontSize: '0.85rem', color: 'rgba(148,163,184,0.78)' }}>Accrued rewards</strong>
						<p style={{ fontSize: '1.5rem', margin: '0.35rem 0 0', fontWeight: 600 }}>
							{summary.totalAccrued.toFixed(4)} {rewardProgramConfig.tokenSymbol}
						</p>
					</div>
				</div>

				<div className="table-wrapper">
					{isLoading ? (
						<p style={{ color: 'rgba(148,163,184,0.8)' }}>Loading program state…</p>
					) : positions.length === 0 ? (
						<p style={{ color: 'rgba(148,163,184,0.8)' }}>
							No stakes yet. Add one above to start accruing cross-chain rewards.
						</p>
					) : (
						<table>
							<thead>
								<tr>
									<th>Staker</th>
									<th>Staked ({rewardProgramConfig.tokenSymbol})</th>
									<th>Accrued</th>
									<th>Total claimed</th>
									<th>Last accrual</th>
									<th>Last claim</th>
								</tr>
							</thead>
							<tbody>
								{positions.map((position) => (
									<tr key={position.address}>
										<td
											className="break-text"
											style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
										>
											{position.address}
										</td>
										<td>{position.staked.toFixed(4)}</td>
										<td>{position.accruedRewards.toFixed(6)}</td>
										<td>{position.totalClaimed.toFixed(6)}</td>
										<td>{new Date(position.lastAccrued).toLocaleTimeString()}</td>
										<td>
											{position.lastClaimed
												? new Date(position.lastClaimed).toLocaleTimeString()
												: '—'}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					)}
				</div>
			</section>

			<p className="tagline">
				Configure environment variables for private keys to execute real transfers. Without them, the API responds with
				simulated payloads so the UX can be demonstrated locally.
			</p>
		</div>
	);
}
