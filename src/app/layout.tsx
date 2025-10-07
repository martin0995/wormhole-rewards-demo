import type { Metadata } from 'next';
import { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
	title: 'Wormhole Reward Bridge',
	description: 'Stake tokens and deliver yield across chains using the Wormhole Token Bridge.',
};

type RootLayoutProps = {
	children: ReactNode;
};

export default function RootLayout({ children }: RootLayoutProps) {
	return (
		<html lang="en">
			<body>
				<main style={{ minHeight: '100vh' }}>{children}</main>
			</body>
		</html>
	);
}
