import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RewardDashboard } from './RewardDashboard';

vi.mock('swr', () => {
	const mutate = vi.fn();
	return {
		default: vi.fn(() => ({
			data: {
				positions: [],
				summary: { totalStaked: 0, totalAccrued: 0 },
			},
			error: undefined,
			mutate,
			isValidating: false,
		})),
	};
});

vi.mock('@solana/web3.js', () => ({
	PublicKey: class {
		private readonly value: string;
		constructor(value: string) {
			this.value = value.trim();
		}
		toBase58() {
			return this.value;
		}
	},
}));

describe('RewardDashboard', () => {
	const recipient = `0x${'a'.repeat(40)}`;

	beforeEach(() => {
		const claimResponse = {
			reward: 0.5,
			bridge: {
				mode: 'simulated' as const,
				destinationChain: 'Berachain',
				recipient,
				logs: ['Simulation mode enabled'],
				sourceTransactions: ['simulated-123'],
				destinationTransactions: [],
				wormholeScanUrl: 'https://wormholescan.io/#/tx/simulated-123',
			},
		};

		const progressResponse = {
			progress: {
				address: 'demo-claim',
				destinationChain: 'Berachain',
				recipient,
				reward: 0.5,
				mode: 'simulated' as const,
				startedAt: Date.now(),
				updatedAt: Date.now(),
				steps: [
					{ key: 'start', label: 'Initiating reward claim', status: 'completed', timestamp: Date.now() },
					{ key: 'quote', label: 'Estimating bridge quote', status: 'completed', timestamp: Date.now() },
					{ key: 'sourceTx', label: 'Source transaction created', status: 'completed', timestamp: Date.now() },
					{ key: 'attestation', label: 'Awaiting guardian attestation', status: 'completed', timestamp: Date.now() },
					{ key: 'destination', label: 'Processing destination transaction', status: 'completed', timestamp: Date.now() },
					{ key: 'complete', label: 'Transfer completed', status: 'completed', timestamp: Date.now() },
				],
			},
		};

		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(JSON.stringify(claimResponse), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				})
			)
			.mockResolvedValue(
				new Response(JSON.stringify(progressResponse), {
					status: 200,
					headers: { 'Content-Type': 'application/json' },
				})
			);

		vi.stubGlobal('fetch', fetchMock);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('renders the transfer status card and toggles detail visibility', async () => {
		render(<RewardDashboard />);
		const user = userEvent.setup();

		const claimAddressInput = screen.getAllByLabelText(/Staker wallet \(Solana\)/i)[1];
		const recipientInput = screen.getByLabelText(/Recipient wallet \(EVM\)/i);

		await user.type(claimAddressInput, 'demo-claim');
		await user.type(recipientInput, recipient);

		await user.click(screen.getByRole('button', { name: /Claim & bridge rewards/i }));

		const collapseButton = await screen.findByLabelText('Hide transfer details');
		expect(collapseButton).toBeInTheDocument();

		await user.click(collapseButton);

		await waitFor(() => {
			expect(screen.getByLabelText('Show transfer details')).toBeInTheDocument();
		});

		expect(screen.queryByText('Initiating reward claim')).not.toBeInTheDocument();
	});
});
