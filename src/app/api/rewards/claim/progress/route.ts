import { NextRequest, NextResponse } from 'next/server';
import { getClaimProgress } from '@/lib/rewards/claimProgressStore';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
	const address = request.nextUrl.searchParams.get('address');
	if (!address) {
		return NextResponse.json({ error: 'Missing address parameter.' }, { status: 400 });
	}

	const progress = getClaimProgress(address);
	return NextResponse.json({ progress: progress ?? null });
}
