import { NextResponse } from 'next/server';
import { z } from 'zod';
import { rewardProgramConfig } from '@/config/rewards';
import { upsertStake } from '@/lib/rewards/stakingStore';

const stakeSchema = z.object({
	address: z.string().min(3, 'Address is required.'),
	amount: z.number().positive('Stake amount must be positive.'),
});

export async function POST(request: Request) {
	const body = await request.json().catch(() => null);
	if (!body) {
		return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
	}

	const parsed = stakeSchema.safeParse({
		address: body.address,
		amount: typeof body.amount === 'number' ? body.amount : Number(body.amount),
	});

	if (!parsed.success) {
		const message = parsed.error.issues.map((issue) => issue.message).join(', ');
		return NextResponse.json({ error: message }, { status: 400 });
	}

	if (parsed.data.amount < rewardProgramConfig.minimumStake) {
		return NextResponse.json(
			{
				error: `Minimum stake is ${rewardProgramConfig.minimumStake} ${rewardProgramConfig.tokenSymbol}.`,
			},
			{ status: 400 }
		);
	}

	const position = upsertStake(parsed.data.address, parsed.data.amount, rewardProgramConfig.rewardApy);

	return NextResponse.json({ position });
}
