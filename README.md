# Cross-Chain SOL Reward Showcase

This project presents a minimal reward portal that simulates cross-chain payouts using Wrapped Token Transfers (WTT). A Solana "company" wallet (supplied through environment variables) is treated as the treasury: stakers accrue rewards off-chain, and when they claim, the app redeems the accumulated amount by bridging native SOL to a user-selected destination chain. The experience runs on Testnet networks by default.

## Project Structure

```plaintext
.
├── src/
│   ├── app/
│   │   ├── api/                 # Next.js route handlers (stake, claim, positions)
│   │   ├── components/          # Client components powering the reward dashboard
│   │   ├── globals.css          # Global styles for the web demo
│   │   └── page.tsx             # Entry page that renders the dashboard
│   ├── config/
│   │   └── rewards.ts           # Reward-program configuration (token, chains, APY)
│   ├── helpers/
│   │   └── helpers.ts           # Signer utilities and decimal helpers
│   ├── lib/
│   │   ├── rewards/             # Reward orchestration + in-memory staking store
│   │   └── wormhole/            # Wormhole client, wrapping helpers, and transfer logic
├── package.json                 # Project dependencies and scripts
├── tsconfig.json                # Next.js + app router TypeScript configuration
└── tsconfig.base.json           # Base TypeScript compiler options shared across the app
```

## Getting Started

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables** (create a `.env` file)
   ```bash
   SOL_PRIVATE_KEY="INSERT_SOLANA_PRIVATE_KEY"
   ETH_PRIVATE_KEY="INSERT_EVM_PRIVATE_KEY"
   SUI_MNEMONIC="INSERT_SUI_MNEMONIC"      # optional unless you extend to Sui
   APTOS_PRIVATE_KEY="INSERT_APTOS_KEY"     # optional unless you extend to Aptos
   ```
   - `SOL_PRIVATE_KEY` is the treasury wallet that pays staking rewards. Fund it on Solana Devnet.
   - `ETH_PRIVATE_KEY` is reused across EVM destinations (Ethereum Sepolia, Polygon, BNB Chain, Avalanche, Arbitrum Sepolia, Base Sepolia, Optimism Sepolia). Fund it on the chains you plan to showcase.

3. **Run the demo**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) to interact with the dashboard.

4. **Run the automated tests**
   ```bash
   npm run test
   ```
   Fast unit and component checks cover the API routes, claim-progress store, and the dashboard’s reward timeline toggle. Use `npm run test:watch` while iterating locally to re-run the suite on file changes.

## How the staking simulation behaves

- **Stake entry**: Provide any Solana wallet address (base58 format) and a stake amount. Nothing is sent on-chain; the amount is recorded in an in-memory ledger to model participation. A checkbox in the UI requires acknowledging this simulation before the stake is accepted.
- **Reward accrual**: Rewards compound continuously at the APY configured in `src/config/rewards.ts`. For the demo, we currently set `rewardApy: 1200`, which makes accrual ticks obvious in just a few seconds. Tweak that value (and any other program parameter) in the same file to match your own showcase.
- **Reward currency**: All balances, accruals, and transfers are denominated in native SOL. Token metadata (symbol and decimals) are derived from the same config file to keep UI and backend in sync.

## Claiming rewards and bridging SOL

1. Choose a destination chain in the UI (Berachain, Ethereum, Polygon, BNB Chain, Avalanche, Arbitrum Sepolia, Base Sepolia, or Optimism Sepolia) and enter the recipient wallet (0x-prefixed EVM address) that should receive the bridged SOL.
2. Click **Claim & bridge rewards**. The API previews the accrued SOL for the staker:
   - If required environment variables are missing, the transfer is simulated. The ledger marks rewards as paid, but no on-chain call occurs. The response includes the reason for the simulation, allowing the UI to communicate it.
   - In live mode, the app ensures the Solana asset is attested on the chosen destination (creating the wrapped SOL asset if necessary), then executes a Wormhole Token Bridge transfer using the treasury wallets. The bridged amount is deducted from the treasury balance.
3. Transaction hashes from the source and destination are returned to the UI for inspection.

## Destination support

The app bridges only to destinations where the Solana native asset has already been attested. The default list (Berachain, Ethereum, Polygon, BNB Chain, Avalanche, Arbitrum Sepolia, Base Sepolia, Optimism Sepolia) has been tested with wrapped SOL and ships ready to demo.

Need attestation helpers, CLI flows, or other WTT examples? Check the upstream [demo-basic-ts-sdk](https://github.com/wormhole-foundation/demo-basic-ts-sdk/tree/main) repository. It contains the standalone scripts and extended scenarios that were trimmed from this focused reward experience.

## Frequently asked questions

- **How quickly do rewards appear?** Rewards accrue continuously. We intentionally crank the APY to 1200 so you can see balances climb within a single refresh. Adjust `rewardApy` in `src/config/rewards.ts` if you prefer a more realistic rate.
- **Where do the bridged SOL funds originate?** The SOL treasury defined in `.env` signs and pays for each transfer. Keep it topped up on Solana Devnet to cover both the reward principal and transaction fees.
- **Can users stake other tokens?** Not in this demo. To showcase a different asset, update `rewardProgramConfig.tokenAddress`, `tokenSymbol`, and `tokenDecimals` to reflect the new asset, and ensure the treasury wallet holds that asset. Native token semantics differ across chains, so that additional adjustments may be necessary.
- **Can I connect Phantom or MetaMask?** Wallet adapters are outside this minimal example. The signing flow operates server-side with the provided private keys. Integrating browser wallets would require a different architecture (client-side signing, secure APIs, production-ready account tracking).

## Notes & troubleshooting

- This showcase runs entirely on testnets. Verify Wormhole Testnet RPC endpoints are responsive before demonstrations.
- Ensure destination wallets exist and are compatible with the selected chains (for example, use an EVM address for EVM chains).
- Low treasury balances, missing attestations, or RPC hiccups will result in failed claims. Review the logged errors or returned messages to quickly diagnose issues.
- If you see “Invalid recipient address,” double-check that the wallet you entered matches the 0x-prefixed format expected by the destination chain.
