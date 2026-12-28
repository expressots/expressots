import { provideSingleton } from "@expressots/core";
import type { CalculationDTO } from "./calculator.dto";

export interface Entry extends CalculationDTO {
    result: number;
    by: string;
}

/** The last calculations, in memory. In your application, this is a database. */
@provideSingleton()
export class HistoryRepository {
    private entries: Entry[] = [];

    async add(entry: Entry): Promise<void> {
        this.entries = [...this.entries, entry].slice(-100);
    }

    async clear(): Promise<void> {
        this.entries = [];
    }
}
