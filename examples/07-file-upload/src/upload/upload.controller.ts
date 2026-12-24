import {
    controller,
    FileUpload,
    Post,
    request,
} from "@expressots/adapter-express";
import { AppError, StatusCode } from "@expressots/core";
import type { Request } from "express";

@controller("/upload")
export class UploadController {
    @Post("/avatar")
    @FileUpload({ fieldName: "avatar" }, { dest: "uploads/" })
    uploadAvatar(@request() req: Request) {
        if (!req.file) {
            throw new AppError(
                "Send a file in the form field `avatar`",
                StatusCode.BadRequest,
            );
        }

        return {
            message: "File uploaded successfully",
            filename: req.file.filename,
            originalname: req.file.originalname,
        };
    }
}
