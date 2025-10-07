import { describe, it, expect, beforeEach } from 'vitest';
import { GET } from './route';
import { resetStore, upsertStake } from '@/lib/rewards/stakingStore';
import { rewardProgramConfig } from '@/config/rewards';

describe('GET /api/rewards/positions', () => {
	beforeEach(() => {
		resetStore();
	});

	it('returns current positions with aggregate totals', async () => {
		upsertStake('Alice', rewardProgramConfig.minimumStake, rewardProgramConfig.rewardApy);
		upsertStake('Bob', rewardProgramConfig.minimumStake * 3, rewardProgramConfig.rewardApy);

		const response = await GET();
		expect(response.status).toBe(200);

		const payload = await response.json();
		expect(payload.positions).toHaveLength(2);
		expect(payload.summary.totalStaked).toBeCloseTo(rewardProgramConfig.minimumStake * 4);
	});
});
