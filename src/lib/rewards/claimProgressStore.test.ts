import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
	startClaimProgress,
	markClaimStep,
	failClaimProgress,
	completeClaimProgress,
	getClaimProgress,
	clearClaimProgress,
} from './claimProgressStore';

const address = 'test-address';

describe('claimProgressStore', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		clearClaimProgress(address);
	});

	afterEach(() => {
		clearClaimProgress(address);
		vi.runOnlyPendingTimers();
		vi.useRealTimers();
	});

	it('tracks step transitions and final completion', () => {
		const initial = startClaimProgress(address, 'Berachain', '0xrecipient');
		expect(initial.steps.find((step) => step.key === 'start')?.status).toBe('active');

		markClaimStep(address, 'quote', 'active', 'Estimating bridge quote…');
	markClaimStep(address, 'quote', 'completed', 'Quote ready');
	markClaimStep(address, 'sourceTx', 'active', 'Submitting source transaction');
	markClaimStep(address, 'sourceTx', 'completed', 'Source transaction hash abc');
	markClaimStep(address, 'attestation', 'completed', 'Guardian attestation received');
	markClaimStep(address, 'destination', 'completed', 'Destination transaction posted');

		let progress = getClaimProgress(address);
		expect(progress?.steps.find((step) => step.key === 'quote')?.status).toBe('completed');

		failClaimProgress(address, 'Temporary failure');
		progress = getClaimProgress(address);
		expect(progress?.error).toBe('Temporary failure');
		expect(progress?.steps.find((step) => step.key === 'complete')?.status).toBe('error');

		completeClaimProgress(address, 'Transfer completed', 'https://wormholescan.io');
		progress = getClaimProgress(address);
		expect(progress?.error).toBeUndefined();
		expect(progress?.steps.every((step) => step.status === 'completed')).toBe(true);

		vi.advanceTimersByTime(2 * 60 * 1000 + 10);
		expect(getClaimProgress(address)).toBeUndefined();
	});
});
