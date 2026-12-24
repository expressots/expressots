import type * as NativeAst from '@typescript/native/ast';
import type * as NativeFs from '@typescript/native/fs';
import type * as NativeSync from '@typescript/native/sync';
import type { NativeBackendName } from '../nativeParserRegistry';
export interface NativeModules {
    ast: typeof NativeAst;
    fs: typeof NativeFs;
    sync: typeof NativeSync;
}
export declare function selectNativeModules(name: NativeBackendName, modules: NativeModules): void;
export declare function getNativeModules(): NativeModules;
export declare function getNativeBackendName(): NativeBackendName;
