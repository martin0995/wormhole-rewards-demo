const STEP_ORDER = ['start', 'quote', 'sourceTx', 'attestation', 'destination', 'complete'] as const;

export type ClaimStepKey = (typeof STEP_ORDER)[number];
export type ClaimStepStatus = 'pending' | 'active' | 'completed' | 'error';

export interface ClaimProgressStep {
	key: ClaimStepKey;
	label: string;
	status: ClaimStepStatus;
	detail?: string;
	timestamp?: number;
}

export interface ClaimProgress {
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

declare global {
	// eslint-disable-next-line no-var
	var __wormholeClaimProgress: Map<string, ClaimProgress> | undefined;
}

const CLEANUP_DELAY_MS = 2 * 60 * 1000;

const progressStore: Map<string, ClaimProgress> =
	globalThis.__wormholeClaimProgress ?? new Map<string, ClaimProgress>();

if (!globalThis.__wormholeClaimProgress) {
	globalThis.__wormholeClaimProgress = progressStore;
}

const cleanupTimers = new Map<string, NodeJS.Timeout>();

const DEFAULT_STEPS: ClaimProgressStep[] = [
	{ key: 'start', label: 'Initiating reward claim', status: 'pending' },
	{ key: 'quote', label: 'Estimating bridge quote', status: 'pending' },
	{ key: 'sourceTx', label: 'Source transaction created', status: 'pending' },
	{ key: 'attestation', label: 'Awaiting guardian attestation', status: 'pending' },
	{ key: 'destination', label: 'Processing destination transaction', status: 'pending' },
	{ key: 'complete', label: 'Transfer completed', status: 'pending' },
];

function normalizeAddress(address: string) {
	return address.trim();
}

function cloneProgress(progress: ClaimProgress): ClaimProgress {
	return {
		...progress,
		steps: progress.steps.map((step) => ({ ...step })),
	};
}

function mutateProgress(address: string, mutator: (progress: ClaimProgress) => void) {
	const key = normalizeAddress(address);
	const progress = progressStore.get(key);
	if (!progress) return;

	mutator(progress);
	progress.updatedAt = Date.now();
}

function clearCleanupTimer(address: string) {
	const key = normalizeAddress(address);
	const timer = cleanupTimers.get(key);
	if (timer) {
		clearTimeout(timer);
		cleanupTimers.delete(key);
	}
}

function scheduleCleanup(address: string) {
	const key = normalizeAddress(address);
	clearCleanupTimer(key);
	const timer = setTimeout(() => {
		progressStore.delete(key);
		cleanupTimers.delete(key);
	}, CLEANUP_DELAY_MS);
	cleanupTimers.set(key, timer);
}

function stepIndex(key: ClaimStepKey) {
	return STEP_ORDER.indexOf(key);
}

export function startClaimProgress(
	address: string,
	destinationChain: string,
	recipient: string,
	reward?: number,
	mode?: 'live' | 'simulated'
) {
	const key = normalizeAddress(address);
	const now = Date.now();
	const steps = DEFAULT_STEPS.map<ClaimProgressStep>((step) => ({
		...step,
		status: step.key === 'start' ? 'active' : 'pending',
		timestamp: step.key === 'start' ? now : undefined,
	}));

	const entry: ClaimProgress = {
		address: key,
		destinationChain,
		recipient,
		reward,
		mode,
		wormholeScanUrl: undefined,
		startedAt: now,
		updatedAt: now,
		steps,
		error: undefined,
	};

	clearCleanupTimer(key);
	progressStore.set(key, entry);
	return cloneProgress(entry);
}

export function getClaimProgress(address: string) {
	const key = normalizeAddress(address);
	const progress = progressStore.get(key);
	if (!progress) return undefined;
	return cloneProgress(progress);
}

export function setClaimMode(address: string, mode: 'live' | 'simulated') {
	mutateProgress(address, (progress) => {
		progress.mode = mode;
	});
}

export function setClaimReward(address: string, reward: number) {
	mutateProgress(address, (progress) => {
		progress.reward = reward;
	});
}

export function setClaimWormholeScanUrl(address: string, url?: string) {
	mutateProgress(address, (progress) => {
		progress.wormholeScanUrl = url;
	});
}

export function markClaimStep(
	address: string,
	key: ClaimStepKey,
	status: ClaimStepStatus,
	detail?: string
) {
	mutateProgress(address, (progress) => {
		const step = progress.steps.find((entry) => entry.key === key);
		if (!step) return;

		const now = Date.now();
		step.status = status;
		step.timestamp = status === 'pending' ? undefined : now;
		if (detail !== undefined) {
			step.detail = detail;
		}

		if (status === 'active') {
			const currentIndex = stepIndex(key);
			for (const prior of progress.steps) {
				const priorIndex = stepIndex(prior.key);
				if (priorIndex < currentIndex && prior.status !== 'completed') {
					prior.status = 'completed';
					if (!prior.timestamp) {
						prior.timestamp = now;
					}
				}
			}
			progress.error = undefined;
		}

		if (status === 'completed') {
			progress.error = undefined;
		}
	});
}

export function failClaimProgress(address: string, message: string) {
	mutateProgress(address, (progress) => {
		progress.error = message;
		const activeStep =
			progress.steps.find((step) => step.status === 'active') ??
			progress.steps.find((step) => step.status === 'pending');
		if (activeStep) {
			activeStep.status = 'error';
			activeStep.detail = message;
			activeStep.timestamp = Date.now();
		}

		const completeStep = progress.steps.find((step) => step.key === 'complete');
		if (completeStep && completeStep.status !== 'completed') {
			completeStep.status = 'error';
			completeStep.detail = message;
			completeStep.timestamp = Date.now();
		}
	});
	scheduleCleanup(address);
}

export function completeClaimProgress(
	address: string,
	detail?: string,
	wormholeScanUrl?: string
) {
	mutateProgress(address, (progress) => {
		progress.error = undefined;
		progress.wormholeScanUrl = wormholeScanUrl ?? progress.wormholeScanUrl;

		for (const step of progress.steps) {
			if (step.key !== 'complete' && step.status === 'active') {
				step.status = 'completed';
				if (!step.timestamp) {
					step.timestamp = Date.now();
				}
			}
			if (step.key === 'complete') {
				step.status = 'completed';
				step.detail = detail ?? step.detail;
				step.timestamp = Date.now();
			}
		}
	});
	scheduleCleanup(address);
}

export function clearClaimProgress(address: string) {
	const key = normalizeAddress(address);
	progressStore.delete(key);
	clearCleanupTimer(key);
}
