import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { POST } from './route';
import { rewardProgramConfig } from '@/config/rewards';
import { resetStore, upsertStake } from '@/lib/rewards/stakingStore';
import { clearClaimProgress } from '@/lib/rewards/claimProgressStore';

const originalSolKey = process.env.SOL_PRIVATE_KEY;
const originalEthKey = process.env.ETH_PRIVATE_KEY;

function buildRequest(body: unknown) {
	return new Request('http://localhost/api/rewards/claim', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
	});
}

const destinationChain = rewardProgramConfig.destinationChain;
const recipientAddress = `0x${'a'.repeat(40)}`;

describe('POST /api/rewards/claim', () => {
beforeEach(() => {
    resetStore();
    clearClaimProgress('demo-claim');
    delete process.env.SOL_PRIVATE_KEY;
    delete process.env.ETH_PRIVATE_KEY;
});

afterEach(() => {
    if (originalSolKey !== undefined) {
        process.env.SOL_PRIVATE_KEY = originalSolKey;
    } else {
        delete process.env.SOL_PRIVATE_KEY;
    }

    if (originalEthKey !== undefined) {
        process.env.ETH_PRIVATE_KEY = originalEthKey;
    } else {
        delete process.env.ETH_PRIVATE_KEY;
    }

    vi.useRealTimers();
});

	it('returns 404 when the staker has no accrued rewards', async () => {
		const response = await POST(
			buildRequest({
				address: 'missing-staker',
				destinationChain,
				recipientAddress,
			})
		);

		expect(response.status).toBe(404);
		const payload = await response.json();
		expect(payload.error).toContain('Nothing to claim');
	});

	it('returns 400 when accrued rewards are below the minimum threshold', async () => {
		upsertStake('demo-claim', rewardProgramConfig.minimumStake, rewardProgramConfig.rewardApy);

		const response = await POST(
			buildRequest({
				address: 'demo-claim',
				destinationChain,
				recipientAddress,
			})
		);

		expect(response.status).toBe(400);
		const payload = await response.json();
		expect(payload.error).toContain('exceed');
	});

	it('returns a simulated claim payload when env keys are missing', async () => {
		vi.useFakeTimers();
		const initialTime = new Date('2024-01-01T00:00:00Z');
		vi.setSystemTime(initialTime);

		upsertStake('demo-claim', rewardProgramConfig.minimumStake * 10, rewardProgramConfig.rewardApy);

		const later = new Date(initialTime.getTime() + 10 * 60 * 1000);
		vi.setSystemTime(later);

		const response = await POST(
			buildRequest({
				address: 'demo-claim',
				destinationChain,
				recipientAddress,
			})
		);

		expect(response.status).toBe(200);
		const payload = await response.json();
		expect(payload.bridge.mode).toBe('simulated');
		expect(payload.reward).toBeGreaterThan(rewardProgramConfig.minimumClaimable);

		clearClaimProgress('demo-claim');
		vi.runOnlyPendingTimers();
	});
});
