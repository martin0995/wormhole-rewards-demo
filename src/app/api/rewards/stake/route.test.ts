import { describe, it, expect, beforeEach } from 'vitest';
import { POST } from './route';
import { rewardProgramConfig } from '@/config/rewards';
import { resetStore } from '@/lib/rewards/stakingStore';

function buildRequest(body: unknown) {
	return new Request('http://localhost/api/rewards/stake', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
	});
}

describe('POST /api/rewards/stake', () => {
	beforeEach(() => {
		resetStore();
	});

	it('rejects stake amounts that are below the minimum', async () => {
		const response = await POST(
			buildRequest({
				address: 'StakeWallet',
				amount: rewardProgramConfig.minimumStake / 2,
			})
		);

		expect(response.status).toBe(400);
		const payload = await response.json();
		expect(payload.error).toContain('Minimum stake is');
	});

	it('creates or updates a stake when payload is valid', async () => {
		const response = await POST(
			buildRequest({
				address: 'StakeWallet',
				amount: rewardProgramConfig.minimumStake * 2,
			})
		);

		expect(response.status).toBe(200);
		const payload = await response.json();
		expect(payload.position.address).toBe('StakeWallet');
		expect(payload.position.staked).toBeGreaterThanOrEqual(rewardProgramConfig.minimumStake * 2);
	});
});
