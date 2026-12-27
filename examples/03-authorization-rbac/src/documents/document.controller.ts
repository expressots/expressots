import {
    controller,
    GET,
    inject,
    PATCH,
    requireAuth,
    type Principal,
} from "@expressots/core";
import { z } from "zod";
import { requirePermission } from "../auth/access";
import type { Account } from "../auth/jwt.authenticator";
import { DocumentService, type DocumentSummary } from "./document.service";

const Params = z.object({ id: z.string() });
type Params = z.infer<typeof Params>;
const Rename = z.strictObject({ title: z.string().min(1) });
type Rename = z.infer<typeof Rename>;

@controller("/documents")
export class DocumentController {
    private readonly documents = inject(DocumentService);

    @GET("/", { guards: [requirePermission("documents:read")] })
    list(): { documents: DocumentSummary[] } {
        return { documents: this.documents.list() };
    }

    // For any caller; the service checks that the document is the caller's.
    @PATCH("/:id", {
        params: Params,
        body: Rename,
        guards: [requireAuth<Account>()],
    })
    rename(input: {
        params: Params;
        body: Rename;
        principal: Principal<Account>;
    }): DocumentSummary {
        const { params, body, principal } = input;
        return this.documents.rename(
            params.id,
            body.title,
            principal.details.id,
        );
    }
}
