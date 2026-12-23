"use client";

import * as React from "react";
import type { AndroidInfo } from "@/lib/android/bridge";
import { androidInfo, noAndroid, subscribeAndroid } from "@/lib/android/state";

export function useAndroidInfo(): AndroidInfo | null {
	return React.useSyncExternalStore(subscribeAndroid, androidInfo, noAndroid);
}

export function useAndroidBridge(): number {
	return useAndroidInfo()?.bridge ?? 0;
}

export function useOpenLabel(): string {
	return useAndroidInfo() ? "Open in another app" : "Open in new tab";
}
