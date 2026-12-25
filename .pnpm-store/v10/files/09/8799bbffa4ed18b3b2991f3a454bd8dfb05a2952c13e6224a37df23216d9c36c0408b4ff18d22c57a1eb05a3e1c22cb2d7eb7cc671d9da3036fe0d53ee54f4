import { ShimWrapped } from "./types.cjs";
export declare const wrap: <Nodule extends object, FieldName extends keyof Nodule>(nodule: Nodule, name: FieldName, wrapper: (original: Nodule[FieldName], name: FieldName) => Nodule[FieldName]) => ShimWrapped | undefined;
export declare const massWrap: <Nodule extends object, FieldName extends keyof Nodule>(nodules: Nodule[], names: FieldName[], wrapper: (original: Nodule[FieldName]) => Nodule[FieldName]) => void;
export declare const unwrap: <Nodule extends object>(nodule: Nodule, name: keyof Nodule) => void;
export declare const massUnwrap: <Nodule extends object>(nodules: Nodule[], names: Array<keyof Nodule>) => void;
//# sourceMappingURL=shimmer.d.cts.map