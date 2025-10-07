const REQUIRED_ENV_VARS = ['SOL_PRIVATE_KEY', 'ETH_PRIVATE_KEY'] as const;

export type BridgeMode = 'live' | 'simulated';

export function getBridgeMode(): { mode: BridgeMode; missing: string[] } {
	const missing = REQUIRED_ENV_VARS.filter((key) => !process.env[key]);
	return {
		mode: missing.length === 0 ? 'live' : 'simulated',
		missing,
	};
}
