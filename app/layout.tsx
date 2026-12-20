import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Sans } from "next/font/google";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { QueryProvider } from "@/components/providers/query-provider";
import { MotionProvider } from "@/components/providers/motion-provider";
import { TitleBar } from "@/components/shell/title-bar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { OPEN_GRAPH, SEO_INDEX, SITE_URL } from "@/lib/site";
import "./globals.css";

const geistSans = Geist({
	variable: "--font-geist-sans",
	subsets: ["latin"],
});

const geistMono = Geist_Mono({
	variable: "--font-geist-mono",
	subsets: ["latin"],
});

const instrumentSans = Instrument_Sans({
	variable: "--font-instrument-sans",
	subsets: ["latin"],
	display: "swap",
});

export const metadata: Metadata = {
	metadataBase: SITE_URL,
	title: {
		default: "raven::Mail Console",
		template: "%s::raven",
	},
	description:
		"Self-hosted email client for Gmail, Outlook, iCloud and any IMAP inbox. See who’s waiting on your reply, what can wait, and ask your inbox anything.",
	openGraph: OPEN_GRAPH,
	twitter: { card: "summary_large_image" },
	robots: SEO_INDEX ? undefined : { index: false, follow: false },
};

export const viewport: Viewport = {
	viewportFit: "cover",
	interactiveWidget: "resizes-content",
	themeColor: [
		{ media: "(prefers-color-scheme: light)", color: "#f3f3f1" },
		{ media: "(prefers-color-scheme: dark)", color: "#050a0b" },
	],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
	return (
		<html
			lang="en"
			suppressHydrationWarning
			className={`${geistSans.variable} ${geistMono.variable} ${instrumentSans.variable} h-full antialiased`}
		>
			<body className="min-h-full flex flex-col font-sans">
				<ThemeProvider
					attribute="class"
					defaultTheme="system"
					enableSystem
					disableTransitionOnChange
				>
					<TooltipProvider delay={300}>
						<TitleBar />
						<NuqsAdapter>
							<QueryProvider>
								<MotionProvider>{children}</MotionProvider>
							</QueryProvider>
						</NuqsAdapter>
					</TooltipProvider>
					<Toaster
						position="top-center"
						richColors
						closeButton
						offset={{ top: "calc(24px + var(--safe-t))" }}
						mobileOffset={{ top: "calc(16px + var(--safe-t))" }}
					/>
				</ThemeProvider>
			</body>
		</html>
	);
}
