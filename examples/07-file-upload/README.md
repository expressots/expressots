# 07-file-upload

Takes an uploaded image with the platform's `FormData` and `File`, checks it, and stores it under a name of its own.

## Run

Node.js 22.9.0 or newer.

```sh
npm install
npm run dev          # http://localhost:3000/api
```

`.env.example` lists the optional settings; copy it to `.env` to change one.

## Try it

```sh
printf '\211PNG\r\n\032\n' > me.png        # the first bytes of a PNG
echo '<html>' > page.png                   # not a PNG
head -c 6000000 /dev/zero > large.png      # over 5 MiB

curl -i localhost:3000/api/upload/avatar -F avatar=@me.png                       # 201, with the stored name
curl -i localhost:3000/api/upload/avatar -F name=Ada                             # 400: no file
curl -i localhost:3000/api/upload/avatar -F avatar=@me.png -F avatar=@me.png     # 400: two files
curl -i localhost:3000/api/upload/avatar -F avatar=@large.png                    # 413
curl -i localhost:3000/api/upload/avatar -F 'avatar=@page.png;type=image/png'    # 415: the bytes decide
```

## How it works

- **The form is the body.** A field of `multipart/form-data` is a `File` in `body`, checked by the route's schema like any other value. No upload package is needed.
- **The size.** `maxBodySize` on the route counts the whole form, so the image can have a little less than 5 MiB. A larger form is refused at its `Content-Length`, or at 5 MiB when it has none.
- **The type.** The caller writes a file's `type` and `name`. The server reads the first bytes instead, and picks the stored name and its extension. First bytes do not prove that the rest is an image: decode it before you rely on that. When you send a file back, name its type yourself and keep `X-Content-Type-Options: nosniff`, which `secureHeaders()` sets.
- **Memory.** The whole form is held in memory, more than once while it is parsed and stored. Plan for a few times 5 MiB for each upload that runs at the same time. For large files, let the client upload to your storage with a signed URL.
- **The routes are open**, and anyone can fill the disk. For a sign-in, see [02-jwt-authentication](../02-jwt-authentication/): with a guard on the route, a refused caller's body is not read.

## Files

| File                              | What it shows                                                |
| --------------------------------- | ------------------------------------------------------------ |
| `src/upload/upload.controller.ts` | The route: the form's schema and the size limit              |
| `src/upload/image.storage.ts`     | The check of the first bytes, the random name, the directory |
| `src/env.ts`                      | `UPLOAD_DIR` and `PORT`                                      |
| `test/upload.spec.ts`             | Uploads sent to `app.handler()`                              |

## Tests

`npm test` checks the wiring, then sends real forms: each image type, a path as the file name, and every refusal. The images go to a temporary directory.

## Next

- [Body size and uploads](https://doc.expresso-ts.com/docs/v5-preview/routes#body-size-and-uploads)
- [Guards](https://doc.expresso-ts.com/docs/v5-preview/guards)
