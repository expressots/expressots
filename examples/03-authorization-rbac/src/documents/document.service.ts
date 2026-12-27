import { AppError, provideSingleton, StatusCode } from "@expressots/core";

export interface DocumentSummary {
    id: string;
    title: string;
}

interface StoredDocument extends DocumentSummary {
    ownerId: string;
}

/** Documents, in memory. The one place that knows who owns what. */
@provideSingleton()
export class DocumentService {
    private readonly documents: StoredDocument[] = [
        { id: "doc1", title: "Getting started", ownerId: "u1" },
    ];

    list(): DocumentSummary[] {
        return this.documents.map(({ id, title }) => ({ id, title }));
    }

    rename(id: string, title: string, callerId: string): DocumentSummary {
        const document = this.documents.find((one) => one.id === id);
        // One answer for both, so that nobody can find out which ids exist.
        if (document?.ownerId !== callerId)
            throw new AppError("No such document", StatusCode.NotFound);
        document.title = title;
        return { id, title };
    }
}
