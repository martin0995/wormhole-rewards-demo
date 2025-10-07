import { NextResponse } from 'next/server';
import { listStakes } from '@/lib/rewards/stakingStore';
import { rewardProgramConfig } from '@/config/rewards';

export async function GET() {
	const positions = listStakes(rewardProgramConfig.rewardApy);
	const totalStaked = positions.reduce((sum, position) => sum + position.staked, 0);
	const totalAccrued = positions.reduce((sum, position) => sum + position.accruedRewards, 0);

	return NextResponse.json({
		positions,
		summary: {
			totalStaked,
			totalAccrued,
		},
	});
}
