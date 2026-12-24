import type { ParseAndGenerateServicesResult } from './parser';
import type { TSESTreeOptions } from './parser-options';
import type { ParseSettings } from './parseSettings';
export type NativeBackendName = 'tsgo' | 'tsrs';
export type ParseAndGenerateNativeServices = <T extends TSESTreeOptions>(parseSettings: ParseSettings) => ParseAndGenerateServicesResult<T>;
export interface NativeBackend {
    clearProjectService: () => void;
    parse: ParseAndGenerateNativeServices;
}
export declare function registerNativeBackend(name: NativeBackendName, registered: NativeBackend): void;
export declare function getNativeParser(name: NativeBackendName): ParseAndGenerateNativeServices | undefined;
export declare function getNativeBackendLoadError(): unknown;
export declare function clearNativeBackendCaches(): void;
