import {
    controller,
    FileUpload,
    Post,
    request,
} from "@expressots/adapter-express";
import { AppError, StatusCode } from "@expressots/core";
import type { Request } from "express";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];

@controller("/upload")
export class UploadController {
    @Post("/avatar")
    @FileUpload(
        { fieldName: "avatar" },
        {
            dest: "uploads/",
            limits: { fileSize: 5 * 1024 * 1024, files: 1 },
            fileFilter: (_req, file, callback) => {
                // The type is what the caller says the file is. Check the
                // content before you serve the file or read it as an image.
                if (IMAGE_TYPES.includes(file.mimetype)) {
                    callback(null, true);
                } else {
                    callback(
                        new Error("Send a JPEG, PNG, GIF or WebP image"),
                        false,
                    );
                }
            },
        },
    )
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
