import { POST, StatusCode, controller, inject } from "@expressots/core";
import { z } from "zod";
import { ImageStorage } from "./image.storage";

// One file in the form field `avatar`, and no other field. Two files in it
// are an array, which is refused too.
const AvatarSchema = z.strictObject({
    avatar: z.file("Send one file in the form field `avatar`"),
});
type AvatarDTO = z.infer<typeof AvatarSchema>;

@controller("/upload")
export class UploadController {
    private readonly images = inject(ImageStorage);

    // maxBodySize counts the whole form: a larger one is a 413.
    @POST("/avatar", {
        body: AvatarSchema,
        maxBodySize: 5 * 1024 * 1024,
        status: StatusCode.Created,
    })
    async uploadAvatar({ body: { avatar } }: { body: AvatarDTO }): Promise<{
        message: string;
        filename: string;
        originalname: string;
    }> {
        return {
            message: "File uploaded successfully",
            filename: await this.images.save(avatar),
            originalname: avatar.name,
        };
    }
}
