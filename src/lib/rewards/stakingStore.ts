const MS_PER_YEAR = 1000 * 60 * 60 * 24 * 365;
const DEFAULT_APY = 0.12;

export interface StakePosition {
	address: string;
	staked: number;
	accruedRewards: number;
	totalClaimed: number;
	lastAccrued: number;
	lastClaimed: number | null;
}

declare global {
	// eslint-disable-next-line no-var
	var __wormholeRewardPositions: Map<string, StakePosition> | undefined;
}

const positions: Map<string, StakePosition> =
	globalThis.__wormholeRewardPositions ?? new Map<string, StakePosition>();

if (!globalThis.__wormholeRewardPositions) {
	globalThis.__wormholeRewardPositions = positions;
}

function accrue(position: StakePosition, apy = DEFAULT_APY) {
	const now = Date.now();
	const elapsed = now - position.lastAccrued;
	if (elapsed <= 0) return position;

	const rewardPerMs = (position.staked * apy) / MS_PER_YEAR;
	position.accruedRewards += rewardPerMs * elapsed;
	position.lastAccrued = now;
	return position;
}

export function upsertStake(address: string, amount: number, apy = DEFAULT_APY) {
	const normalized = address.trim();
	if (!positions.has(normalized)) {
		positions.set(normalized, {
			address: normalized,
			staked: 0,
			accruedRewards: 0,
			totalClaimed: 0,
			lastAccrued: Date.now(),
			lastClaimed: null,
		});
	}

	const position = positions.get(normalized)!;
	accrue(position, apy);
	position.staked += amount;

	return { ...position };
}

export function getStake(address: string, apy = DEFAULT_APY) {
	const normalized = address.trim();
	const position = positions.get(normalized);
	if (!position) return undefined;
	accrue(position, apy);
	return { ...position };
}

export function listStakes(apy = DEFAULT_APY) {
	return Array.from(positions.values()).map((position) => {
		accrue(position, apy);
		return { ...position };
	});
}

export function previewClaim(address: string, apy = DEFAULT_APY) {
	const normalized = address.trim();
	const position = positions.get(normalized);
	if (!position) return undefined;

	accrue(position, apy);
	return {
		reward: position.accruedRewards,
		position: { ...position },
	};
}

export function commitClaim(address: string, amount: number, apy = DEFAULT_APY) {
	const normalized = address.trim();
	const position = positions.get(normalized);
	if (!position) return undefined;

	accrue(position, apy);
	const available = position.accruedRewards;
	if (amount <= 0 || available <= 0) return undefined;

	const remaining = available - amount;
	position.accruedRewards = remaining > 1e-9 ? remaining : 0;
	position.totalClaimed += amount;
	position.lastClaimed = Date.now();

	return { ...position };
}

export function resetStore() {
	positions.clear();
}
